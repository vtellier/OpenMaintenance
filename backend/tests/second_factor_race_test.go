package tests

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/accounts"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
)

// Issue #293: two second-factor requests at the same time. The handlers read
// the clock between the read of the second factor and the write that depends
// on it, so the clock is where these tests let the other request run: the
// interleaving is the same on every run.

// onClockRead runs fn once, inside the nth read of the clock from now on. The
// clock itself stays the real one.
func onClockRead(h *handlers.Handler, n int, fn func()) {
	reads := 0
	h.Now = func() time.Time {
		reads++
		if reads == n {
			fn()
		}
		return time.Now()
	}
}

// pendingSignIn takes the password step, and returns the pending session's
// cookie.
func pendingSignIn(t *testing.T, e *echo.Echo, username string) *http.Cookie {
	t.Helper()
	rec := do(e, http.MethodPost, "/api/session", map[string]string{"username": username, "password": goodPassword})
	if rec.Code != http.StatusOK {
		t.Fatalf("password step: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	return sessionCookie(t, rec)
}

const codeStep = "/api/session/second-factor"

// Issue #293: of two sign-ins with the same code, only one gets a session.
func TestSignIn_ACodeWorksOnceForTwoRequestsAtTheSameTime(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, false)
	secret, _, _ := turnOn(t, e, h, "alice")
	first, second := pendingSignIn(t, e, "alice"), pendingSignIn(t, e, "alice")
	body := map[string]string{"code": accounts.TOTPCode(secret, accounts.TimeStep(time.Now())+1)}

	// Read 1 finds the session, read 2 is after the second factor is read.
	var other *httptest.ResponseRecorder
	onClockRead(h, 2, func() { other = do(e, http.MethodPost, codeStep, body, first) })
	rec := do(e, http.MethodPost, codeStep, body, second)

	if other == nil || other.Code != http.StatusNoContent {
		t.Fatalf("the first request: expected 204, got %+v", other)
	}
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "wrong_code") {
		t.Errorf("the second request: expected 400 wrong_code, got %d (%s)", rec.Code, rec.Body.String())
	}
	if len(rec.Result().Cookies()) != 0 {
		t.Error("the second request got a session cookie")
	}
}

// Issue #293: a code that signs in at the same time does not also turn the
// second factor off.
func TestDisableSecondFactor_ACodeUsedAtTheSameTimeIsWrong(t *testing.T) {
	e, h, _ := newTestServer(t)
	acc := seedAccount(t, h, "alice", goodPassword, false)
	secret, _, cookie := turnOn(t, e, h, "alice")
	pending := pendingSignIn(t, e, "alice")
	code := accounts.TOTPCode(secret, accounts.TimeStep(time.Now())+1)

	// Read 1 finds the session, read 2 counts the password, read 3 is after
	// the second factor is read.
	var other *httptest.ResponseRecorder
	onClockRead(h, 3, func() {
		other = do(e, http.MethodPost, codeStep, map[string]string{"code": code}, pending)
	})
	rec := do(e, http.MethodPost, "/api/account/second-factor/disable",
		map[string]string{"current_password": goodPassword, "code": code}, cookie)

	if other == nil || other.Code != http.StatusNoContent {
		t.Fatalf("the sign-in: expected 204, got %+v", other)
	}
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "wrong_code") {
		t.Errorf("disable: expected 400 wrong_code, got %d (%s)", rec.Code, rec.Body.String())
	}
	if sf, ok, err := db.GetSecondFactor(h.DB, acc.ID); err != nil || !ok || sf.ConfirmedAt == nil {
		t.Errorf("the second factor is off: ok=%v err=%v", ok, err)
	}
}

// Issue #293: of two confirmations, only one answers recovery codes, and they
// are the ones that work.
func TestConfirmSecondFactor_TwoAtTheSameTime(t *testing.T) {
	e, h, _ := newTestServer(t)
	acc := seedAccount(t, h, "alice", goodPassword, false)
	cookie := signIn(t, e, "alice", goodPassword)
	secret := setupSecondFactor(t, e, h, cookie, acc)
	body := map[string]string{"code": accounts.TOTPCode(secret, accounts.TimeStep(time.Now()))}
	const confirm = "/api/account/second-factor/confirm"

	// Read 1 finds the session, read 2 is after the setup is read.
	var other *httptest.ResponseRecorder
	onClockRead(h, 2, func() { other = do(e, http.MethodPost, confirm, body, cookie) })
	rec := do(e, http.MethodPost, confirm, body, cookie)

	if other == nil || other.Code != http.StatusOK {
		t.Fatalf("the first confirmation: expected 200, got %+v", other)
	}
	if rec.Code != http.StatusNotFound {
		t.Errorf("the second confirmation: expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}
	var shown codesResponse
	if err := json.Unmarshal(other.Body.Bytes(), &shown); err != nil || len(shown.RecoveryCodes) != 10 {
		t.Fatalf("the first confirmation's codes: %v (%s)", err, other.Body.String())
	}
	if rec := do(e, http.MethodPost, codeStep, map[string]string{"code": shown.RecoveryCodes[0]}, pendingSignIn(t, e, "alice")); rec.Code != http.StatusNoContent {
		t.Errorf("a recovery code of the first confirmation: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// Issue #293: a setup that runs at the same time as the confirmation does not
// turn the second factor off.
func TestSetupSecondFactor_ConfirmedAtTheSameTime(t *testing.T) {
	e, h, _ := newTestServer(t)
	acc := seedAccount(t, h, "alice", goodPassword, false)
	cookie := signIn(t, e, "alice", goodPassword)
	secret := setupSecondFactor(t, e, h, cookie, acc)

	// Read 1 finds the session, read 2 counts the password, read 3 is after
	// the setup in progress is read.
	var other *httptest.ResponseRecorder
	onClockRead(h, 3, func() {
		other = do(e, http.MethodPost, "/api/account/second-factor/confirm",
			map[string]string{"code": accounts.TOTPCode(secret, accounts.TimeStep(time.Now()))}, cookie)
	})
	rec := do(e, http.MethodPost, "/api/account/second-factor/setup",
		map[string]string{"current_password": goodPassword}, cookie)

	if other == nil || other.Code != http.StatusOK {
		t.Fatalf("the confirmation: expected 200, got %+v", other)
	}
	if rec.Code != http.StatusConflict {
		t.Errorf("the setup: expected 409, got %d (%s)", rec.Code, rec.Body.String())
	}
	if sf, ok, err := db.GetSecondFactor(h.DB, acc.ID); err != nil || !ok || sf.ConfirmedAt == nil {
		t.Errorf("the second factor is off: ok=%v err=%v", ok, err)
	}
}

// Issue #293: the routes that carry a code refuse plain HTTP from a public
// address, like those that carry a password (doc/accounts.md, Plain HTTP),
// unless auth.allow_insecure_sign_in.
func TestSecondFactorCodes_PlainHTTPFromAPublicAddress(t *testing.T) {
	fromPublic := func(e *echo.Echo, path, code string, cookie *http.Cookie) *httptest.ResponseRecorder {
		body, _ := json.Marshal(map[string]string{"code": code})
		req := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(body))
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		req.RemoteAddr = "203.0.113.7:4000"
		req.AddCookie(cookie)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		return rec
	}

	t.Run("the sign-in code step", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		seedAccount(t, h, "alice", goodPassword, false)
		secret, _, _ := turnOn(t, e, h, "alice")
		pending := pendingSignIn(t, e, "alice")
		code := accounts.TOTPCode(secret, accounts.TimeStep(time.Now())+1)

		rec := fromPublic(e, codeStep, code, pending)
		if rec.Code != http.StatusForbidden || errorOf(t, rec) != plainHTTP {
			t.Fatalf("got %d (%s), want 403 %q", rec.Code, rec.Body.String(), plainHTTP)
		}
		h.AllowInsecureSignIn = true
		if rec := fromPublic(e, codeStep, code, pending); rec.Code != http.StatusNoContent {
			t.Errorf("with the setting: got %d (%s), want 204", rec.Code, rec.Body.String())
		}
	})

	t.Run("the confirmation", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		acc := seedAccount(t, h, "alice", goodPassword, false)
		cookie := signIn(t, e, "alice", goodPassword)
		secret := setupSecondFactor(t, e, h, cookie, acc)
		code := accounts.TOTPCode(secret, accounts.TimeStep(time.Now()))
		const confirm = "/api/account/second-factor/confirm"

		rec := fromPublic(e, confirm, code, cookie)
		if rec.Code != http.StatusForbidden || errorOf(t, rec) != plainHTTP {
			t.Fatalf("got %d (%s), want 403 %q", rec.Code, rec.Body.String(), plainHTTP)
		}
		h.AllowInsecureSignIn = true
		if rec := fromPublic(e, confirm, code, cookie); rec.Code != http.StatusOK {
			t.Errorf("with the setting: got %d (%s), want 200", rec.Code, rec.Body.String())
		}
	})
}
