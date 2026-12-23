package tests

import (
	"encoding/base32"
	"encoding/base64"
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

// Issue #236: turning the second factor on — the current password, a secret
// to scan, a first code, ten recovery codes shown once (doc/accounts.md,
// "Turning it on"). Sign-in is not affected by this slice.

// setupResponse is the answer of POST /account/second-factor/setup.
type setupResponse struct {
	Key   string `json:"key"`
	Uri   string `json:"uri"`
	QrPng string `json:"qr_png"`
}

// codesResponse is the answer of confirm and recovery-codes.
type codesResponse struct {
	RecoveryCodes []string `json:"recovery_codes"`
}

// setupSecondFactor turns the second factor on for the account the cookie
// belongs to, and returns the stored secret so tests can compute codes.
func setupSecondFactor(t *testing.T, e *echo.Echo, h *handlers.Handler, cookie *http.Cookie, acc db.Account) []byte {
	t.Helper()
	rec := do(e, http.MethodPost, "/api/account/second-factor/setup",
		map[string]string{"current_password": goodPassword}, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("setup: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	sf, ok, err := db.GetSecondFactor(h.DB, acc.ID)
	if err != nil || !ok {
		t.Fatalf("GetSecondFactor: ok=%v err=%v", ok, err)
	}
	return sf.Secret
}

func TestSetupSecondFactor(t *testing.T) {
	e, h, _ := newTestServer(t)
	acc := seedAccount(t, h, "alice", goodPassword, false)
	cookie := signIn(t, e, "alice", goodPassword)

	// No session: 401, as Change password.
	rec := do(e, http.MethodPost, "/api/account/second-factor/setup", map[string]string{"current_password": goodPassword})
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("without a session: expected 401, got %d (%s)", rec.Code, rec.Body.String())
	}

	// A wrong current password is a 400 with its code.
	rec = do(e, http.MethodPost, "/api/account/second-factor/setup",
		map[string]string{"current_password": "wrong"}, cookie)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "wrong_current_password") {
		t.Errorf("wrong password: expected 400 wrong_current_password, got %d (%s)", rec.Code, rec.Body.String())
	}

	// The right one starts a setup: the key, the link and a scannable PNG.
	rec = do(e, http.MethodPost, "/api/account/second-factor/setup",
		map[string]string{"current_password": goodPassword}, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("setup: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var setup setupResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &setup); err != nil {
		t.Fatalf("setup answer: %v (%s)", err, rec.Body.String())
	}
	sf, ok, err := db.GetSecondFactor(h.DB, acc.ID)
	if err != nil || !ok {
		t.Fatalf("GetSecondFactor: ok=%v err=%v", ok, err)
	}
	wantKey := accounts.TOTPSetupKey(sf.Secret)
	if setup.Key != wantKey {
		t.Errorf("key = %q, want %q", setup.Key, wantKey)
	}
	if !strings.HasPrefix(setup.Uri, "otpauth://totp/OpenMaintenance:alice?") {
		t.Errorf("uri = %q, want the otpauth link for OpenMaintenance:alice", setup.Uri)
	}
	png, err := base64.StdEncoding.DecodeString(setup.QrPng)
	if err != nil {
		t.Fatalf("qr_png is not base64: %v", err)
	}
	if !strings.HasPrefix(string(png[:8]), "\x89PNG\r\n\x1a\n") {
		t.Error("qr_png does not decode to a PNG image")
	}
	if _, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(setup.Key); err != nil {
		t.Errorf("key is not base32: %v", err)
	}
}

func TestConfirmSecondFactor(t *testing.T) {
	e, h, _ := newTestServer(t)
	acc := seedAccount(t, h, "alice", goodPassword, false)
	cookie := signIn(t, e, "alice", goodPassword)
	other := signIn(t, e, "alice", goodPassword)

	// Without a setup, there is nothing to confirm.
	rec := do(e, http.MethodPost, "/api/account/second-factor/confirm", map[string]string{"code": "123456"}, cookie)
	if rec.Code != http.StatusNotFound {
		t.Errorf("no setup: expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}

	secret := setupSecondFactor(t, e, h, cookie, acc)

	// A wrong code is a 400 that says so.
	rec = do(e, http.MethodPost, "/api/account/second-factor/confirm", map[string]string{"code": "000000"}, cookie)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "wrong_code") {
		t.Errorf("wrong code: expected 400 wrong_code, got %d (%s)", rec.Code, rec.Body.String())
	}

	// The code the app shows turns it on: ten recovery codes, once.
	code := accounts.TOTPCode(secret, accounts.TimeStep(time.Now()))
	rec = do(e, http.MethodPost, "/api/account/second-factor/confirm", map[string]string{"code": code}, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("confirm: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var codes codesResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &codes); err != nil {
		t.Fatalf("confirm answer: %v (%s)", err, rec.Body.String())
	}
	if len(codes.RecoveryCodes) != 10 {
		t.Errorf("recovery codes = %d, want 10 (%v)", len(codes.RecoveryCodes), codes.RecoveryCodes)
	}
	for _, c := range codes.RecoveryCodes {
		if len(c) != 11 || c[5] != '-' {
			t.Errorf("recovery code %q is not k7qm2-x9cfd", c)
		}
	}

	// The account's other sessions end; the one in use stays.
	rec = do(e, http.MethodGet, "/api/session", nil, other)
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("the other session: expected 401, got %d (%s)", rec.Code, rec.Body.String())
	}
	rec = do(e, http.MethodGet, "/api/session", nil, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("the session in use: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), `"second_factor":true`) {
		t.Errorf("session answer does not say the second factor is on: %s", rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), `"recovery_codes_left":10`) {
		t.Errorf("session answer does not count the codes left: %s", rec.Body.String())
	}

	// The first code cannot be used again, and a second confirm finds no
	// setup: the factor is on.
	rec = do(e, http.MethodPost, "/api/account/second-factor/confirm", map[string]string{"code": code}, cookie)
	if rec.Code != http.StatusNotFound {
		t.Errorf("confirm again: expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}

	// A setup cannot be started while the factor is on.
	rec = do(e, http.MethodPost, "/api/account/second-factor/setup",
		map[string]string{"current_password": goodPassword}, cookie)
	if rec.Code != http.StatusConflict {
		t.Errorf("setup while on: expected 409, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// TestConfirmSecondFactor_ExpiredSetup: a setup older than 15 minutes cannot
// be confirmed.
func TestConfirmSecondFactor_ExpiredSetup(t *testing.T) {
	e, h, _ := newTestServer(t)
	acc := seedAccount(t, h, "alice", goodPassword, false)
	cookie := signIn(t, e, "alice", goodPassword)

	secret, err := accounts.NewTOTPSecret()
	if err != nil {
		t.Fatalf("NewTOTPSecret: %v", err)
	}
	if err := db.StartSecondFactorSetup(h.DB, acc.ID, secret, time.Now().Add(-db.SecondFactorSetupValidity-2*time.Second)); err != nil {
		t.Fatalf("StartSecondFactorSetup: %v", err)
	}
	code := accounts.TOTPCode(secret, accounts.TimeStep(time.Now()))
	rec := do(e, http.MethodPost, "/api/account/second-factor/confirm", map[string]string{"code": code}, cookie)
	if rec.Code != http.StatusNotFound {
		t.Errorf("expired setup: expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// TestConfirmSecondFactor_Guessing: wrong codes count in the sign-in
// counters — five of them, and the next attempt waits.
func TestConfirmSecondFactor_Guessing(t *testing.T) {
	e, h, _ := newTestServer(t)
	acc := seedAccount(t, h, "alice", goodPassword, false)
	cookie := signIn(t, e, "alice", goodPassword)
	secret := setupSecondFactor(t, e, h, cookie, acc)

	for i := 0; i < 5; i++ {
		rec := do(e, http.MethodPost, "/api/account/second-factor/confirm", map[string]string{"code": "000000"}, cookie)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("wrong code %d: expected 400, got %d (%s)", i+1, rec.Code, rec.Body.String())
		}
	}
	rec := do(e, http.MethodPost, "/api/account/second-factor/confirm",
		map[string]string{"code": accounts.TOTPCode(secret, accounts.TimeStep(time.Now()))}, cookie)
	if rec.Code != http.StatusTooManyRequests {
		t.Errorf("after five wrong codes: expected 429, got %d (%s)", rec.Code, rec.Body.String())
	}
}

func TestRegenerateSecondFactorRecoveryCodes(t *testing.T) {
	e, h, _ := newTestServer(t)
	acc := seedAccount(t, h, "alice", goodPassword, false)
	cookie := signIn(t, e, "alice", goodPassword)
	secret := setupSecondFactor(t, e, h, cookie, acc)
	code := accounts.TOTPCode(secret, accounts.TimeStep(time.Now()))
	rec := do(e, http.MethodPost, "/api/account/second-factor/confirm", map[string]string{"code": code}, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("confirm: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var first codesResponse
	json.Unmarshal(rec.Body.Bytes(), &first)

	// While the factor is off it is a 404 — checked with a fresh account.
	// A wrong password is a 400.
	rec = do(e, http.MethodPost, "/api/account/second-factor/recovery-codes",
		map[string]string{"current_password": "wrong"}, cookie)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "wrong_current_password") {
		t.Errorf("wrong password: expected 400 wrong_current_password, got %d (%s)", rec.Code, rec.Body.String())
	}

	// The right password makes ten new codes; the old ones stop working.
	rec = do(e, http.MethodPost, "/api/account/second-factor/recovery-codes",
		map[string]string{"current_password": goodPassword}, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("recovery-codes: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var second codesResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &second); err != nil {
		t.Fatalf("recovery-codes answer: %v (%s)", err, rec.Body.String())
	}
	if len(second.RecoveryCodes) != 10 {
		t.Errorf("recovery codes = %d, want 10", len(second.RecoveryCodes))
	}
	for _, old := range first.RecoveryCodes {
		if used, err := db.ConsumeRecoveryCode(h.DB, acc.ID, accounts.HashRecoveryCode(old)); err != nil || used {
			t.Errorf("an old code still works: %q", old)
		}
	}
	if left, err := db.CountRecoveryCodes(h.DB, acc.ID); err != nil || left != 10 {
		t.Errorf("codes left = %d (err %v), want 10", left, err)
	}
}

// TestRegenerateSecondFactorRecoveryCodes_WhileOff: with no second factor
// the route answers 404, after the password.
func TestRegenerateSecondFactorRecoveryCodes_WhileOff(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, false)
	cookie := signIn(t, e, "alice", goodPassword)

	rec := do(e, http.MethodPost, "/api/account/second-factor/recovery-codes",
		map[string]string{"current_password": goodPassword}, cookie)
	if rec.Code != http.StatusNotFound {
		t.Errorf("while off: expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// TestGetSession_WithoutSecondFactor: the session answer says the factor is
// off, and no recovery-code count.
func TestGetSession_WithoutSecondFactor(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, false)
	cookie := signIn(t, e, "alice", goodPassword)

	rec := do(e, http.MethodGet, "/api/session", nil, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("session: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), `"second_factor":false`) {
		t.Errorf("session answer does not say the factor is off: %s", rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), `"recovery_codes_left":null`) {
		t.Errorf("session answer must show a null recovery-code count while off: %s", rec.Body.String())
	}
}

// Issue #304: a wrong first code is logged as a wrong code, not as a wrong
// password (doc/accounts.md: "with the step at the end").
func TestConfirmSecondFactor_WrongCodeIsLoggedAsTheCodeStep(t *testing.T) {
	e, h, _ := newTestServer(t)
	acc := seedAccount(t, h, "alice", goodPassword, false)
	cookie := signIn(t, e, "alice", goodPassword)
	setupSecondFactor(t, e, h, cookie, acc)
	logged := captureLog(t)

	rec := do(e, http.MethodPost, "/api/account/second-factor/confirm", map[string]string{"code": "000000"}, cookie)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("wrong code: expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}

	line := strings.TrimSpace(logged.String())
	if !strings.Contains(line, `sign-in failed: username="alice" ip=`) || !strings.HasSuffix(line, " step=code") {
		t.Errorf("logged %q, want a sign-in failed line ending in step=code", line)
	}
}
