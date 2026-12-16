package tests

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/accounts"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
)

// Issue #236: the sign-in code step (doc/accounts.md, "Signing in with a
// second factor"). The password is right; a pending session, 5 minutes,
// opens nothing but the code step; a right code — from the app or a
// recovery code — opens an ordinary session.

// turnOn makes a signed-in account's second factor on, through the API as a
// person does, and returns the stored secret and the account's recovery
// codes.
func turnOn(t *testing.T, e *echo.Echo, h *handlers.Handler, username string) (secret []byte, codes []string, cookie *http.Cookie) {
	t.Helper()
	acc, _, _, err := db.FindAccountForSignIn(h.DB, username)
	if err != nil {
		t.Fatalf("find account: %v", err)
	}
	cookie = signIn(t, e, username, goodPassword)
	rec := do(e, http.MethodPost, "/api/account/second-factor/setup",
		map[string]string{"current_password": goodPassword}, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("setup: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	sf, ok, err := db.GetSecondFactor(h.DB, acc.ID)
	if err != nil || !ok {
		t.Fatalf("GetSecondFactor: ok=%v err=%v", ok, err)
	}
	code := accounts.TOTPCode(sf.Secret, accounts.TimeStep(time.Now()))
	rec = do(e, http.MethodPost, "/api/account/second-factor/confirm", map[string]string{"code": code}, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("confirm: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var answer codesResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &answer); err != nil {
		t.Fatalf("confirm answer: %v", err)
	}
	return sf.Secret, answer.RecoveryCodes, cookie
}

func TestSignIn_SecondFactorStep(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, false)
	secret, _, _ := turnOn(t, e, h, "alice")

	// The password step now answers 200 with a pending session's cookie.
	rec := do(e, http.MethodPost, "/api/session", map[string]string{"username": "alice", "password": goodPassword})
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"second_factor":true`) {
		t.Fatalf("sign in: expected 200 second_factor, got %d (%s)", rec.Code, rec.Body.String())
	}
	pending := sessionCookie(t, rec)
	if pending.MaxAge > 5*60 {
		t.Errorf("the pending cookie lives %d seconds, want at most 5 minutes", pending.MaxAge)
	}

	// The pending session opens nothing: not the session answer, not a data
	// route (doc/accounts.md, "A pending session").
	if rec := do(e, http.MethodGet, "/api/session", nil, pending); rec.Code != http.StatusUnauthorized {
		t.Errorf("GET /session with a pending cookie: expected 401, got %d (%s)", rec.Code, rec.Body.String())
	}
	if rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, pending); rec.Code != http.StatusUnauthorized {
		t.Errorf("a data route with a pending cookie: expected 401, got %d (%s)", rec.Code, rec.Body.String())
	}

	// A wrong code is refused; the same answer comes for a used code.
	if rec := do(e, http.MethodPost, "/api/session/second-factor", map[string]string{"code": "000000"}, pending); rec.Code != http.StatusBadRequest {
		t.Fatalf("wrong code: expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}
	// The right code opens an ordinary session, with a new cookie. The code
	// of the step after the confirm's: the confirm's own code is spent by
	// the once-only rule, and the window accepts the step after.
	code := accounts.TOTPCode(secret, accounts.TimeStep(time.Now())+1)
	rec = do(e, http.MethodPost, "/api/session/second-factor", map[string]string{"code": code}, pending)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("right code: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	open := sessionCookie(t, rec)
	if open.Value == pending.Value {
		t.Error("the ordinary session reuses the pending token")
	}
	if rec := do(e, http.MethodGet, "/api/session", nil, open); rec.Code != http.StatusOK {
		t.Errorf("the ordinary session: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}

	// The same app code cannot be used again: sign out, in, and it is wrong.
	if rec := do(e, http.MethodDelete, "/api/session", nil, open); rec.Code != http.StatusNoContent {
		t.Fatalf("sign out: expected 204, got %d", rec.Code)
	}
	rec = do(e, http.MethodPost, "/api/session", map[string]string{"username": "alice", "password": goodPassword})
	if rec.Code != http.StatusOK {
		t.Fatalf("second sign in: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	pending2 := sessionCookie(t, rec)
	if rec := do(e, http.MethodPost, "/api/session/second-factor", map[string]string{"code": code}, pending2); rec.Code != http.StatusBadRequest {
		t.Errorf("the same code again: expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// TestSignIn_RecoveryCodeOpensOnce: a recovery code signs in once, typed in
// the same field, and is then used up.
func TestSignIn_RecoveryCodeOpensOnce(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, false)
	_, codes, _ := turnOn(t, e, h, "alice")

	rec := do(e, http.MethodPost, "/api/session", map[string]string{"username": "alice", "password": goodPassword})
	if rec.Code != http.StatusOK {
		t.Fatalf("sign in: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	pending := sessionCookie(t, rec)
	rec = do(e, http.MethodPost, "/api/session/second-factor", map[string]string{"code": codes[0]}, pending)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("a recovery code: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	open := sessionCookie(t, rec)
	if rec := do(e, http.MethodGet, "/api/session", nil, open); rec.Code != http.StatusOK {
		t.Errorf("the recovery code did not open a session: %d (%s)", rec.Code, rec.Body.String())
	}

	// The same recovery code again: refused.
	do(e, http.MethodDelete, "/api/session", nil, open)
	rec = do(e, http.MethodPost, "/api/session", map[string]string{"username": "alice", "password": goodPassword})
	pending = sessionCookie(t, rec)
	rec = do(e, http.MethodPost, "/api/session/second-factor", map[string]string{"code": codes[0]}, pending)
	if rec.Code != http.StatusBadRequest {
		t.Errorf("a used recovery code: expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// TestSignIn_FiveWrongCodesEndThePendingSession: the sixth attempt finds no
// pending session, and the shared counters make the password wait too.
func TestSignIn_FiveWrongCodesEndThePendingSession(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, false)
	turnOn(t, e, h, "alice")

	rec := do(e, http.MethodPost, "/api/session", map[string]string{"username": "alice", "password": goodPassword})
	pending := sessionCookie(t, rec)
	for i := 0; i < 5; i++ {
		rec = do(e, http.MethodPost, "/api/session/second-factor", map[string]string{"code": "000000"}, pending)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("wrong code %d: expected 400, got %d (%s)", i+1, rec.Code, rec.Body.String())
		}
	}
	// The pending session is gone: the cookie opens nothing, not even the
	// code step.
	rec = do(e, http.MethodPost, "/api/session/second-factor", map[string]string{"code": "000000"}, pending)
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("after 5 wrong codes: expected 401, got %d (%s)", rec.Code, rec.Body.String())
	}
	// The counters are shared with the password: the next password attempt
	// waits (the 5 free failures are spent).
	rec = do(e, http.MethodPost, "/api/session", map[string]string{"username": "alice", "password": goodPassword})
	if rec.Code != http.StatusTooManyRequests {
		t.Errorf("the password after 5 wrong codes: expected 429, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// TestSignIn_SignOutEndsAPendingSession: signing out instead of typing the
// code ends the pending session; a new sign-in makes a new one.
func TestSignIn_SignOutEndsAPendingSession(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, false)
	turnOn(t, e, h, "alice")

	rec := do(e, http.MethodPost, "/api/session", map[string]string{"username": "alice", "password": goodPassword})
	pending := sessionCookie(t, rec)
	if rec := do(e, http.MethodDelete, "/api/session", nil, pending); rec.Code != http.StatusNoContent {
		t.Fatalf("sign out: expected 204, got %d", rec.Code)
	}
	rec = do(e, http.MethodPost, "/api/session/second-factor", map[string]string{"code": "000000"}, pending)
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("the signed-out pending session: expected 401, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// TestSetPassword_LinkDoesNotSignInWithASecondFactor: the password is saved
// and the sessions end, but no session opens: the person signs in with the
// code step (doc/accounts.md, "Set-password links and resets").
func TestSetPassword_LinkDoesNotSignInWithASecondFactor(t *testing.T) {
	e, h, _ := newTestServer(t)
	acc := seedAccount(t, h, "alice", goodPassword, false)
	// The session the turn-on keeps open, made before the factor is on.
	open := signIn(t, e, "alice", goodPassword)
	turnOn(t, e, h, "alice")

	newPassword := "a brand new passphrase 42"
	_, token, _, err := db.ResetPassword(h.DB, acc.Username, time.Now())
	if err != nil {
		t.Fatalf("ResetPassword: %v", err)
	}
	rec := do(e, http.MethodPost, "/api/set-password", map[string]string{"token": token, "password": newPassword})
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"second_factor":true`) {
		t.Fatalf("set-password: expected 200 second_factor, got %d (%s)", rec.Code, rec.Body.String())
	}
	for _, c := range rec.Result().Cookies() {
		if c.Name == "om_session" && c.Value != "" {
			t.Error("the set-password link set a session cookie")
		}
	}
	// The old session is gone, the new password works, and the code is still
	// asked.
	if rec := do(e, http.MethodGet, "/api/session", nil, open); rec.Code != http.StatusUnauthorized {
		t.Errorf("the open session: expected 401, got %d", rec.Code)
	}
	rec = do(e, http.MethodPost, "/api/session", map[string]string{"username": "alice", "password": newPassword})
	if rec.Code != http.StatusOK {
		t.Errorf("sign in with the new password: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
}
