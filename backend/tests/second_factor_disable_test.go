package tests

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/accounts"
)

// Issue #236: turning the second factor off (doc/accounts.md, "Turning it
// off"): the current password and a code, no session ending, and the admin's
// accounts list showing who has it on.

// TestDisableSecondFactor: the password and a code turn it off, and no
// session ends.
func TestDisableSecondFactor(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, false)
	secret, codes, cookie := turnOn(t, e, h, "alice")

	// A wrong current password is refused without touching the code.
	rec := do(e, http.MethodPost, "/api/account/second-factor/disable",
		map[string]string{"current_password": "wrong", "code": "000000"}, cookie)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "wrong_current_password") {
		t.Fatalf("wrong password: expected 400 wrong_current_password, got %d (%s)", rec.Code, rec.Body.String())
	}

	// A wrong code is refused with its code.
	rec = do(e, http.MethodPost, "/api/account/second-factor/disable",
		map[string]string{"current_password": goodPassword, "code": "000000"}, cookie)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "wrong_code") {
		t.Fatalf("wrong code: expected 400 wrong_code, got %d (%s)", rec.Code, rec.Body.String())
	}

	// A recovery code turns it off, and no session ends.
	rec = do(e, http.MethodPost, "/api/account/second-factor/disable",
		map[string]string{"current_password": goodPassword, "code": codes[0]}, cookie)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("disable: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	rec = do(e, http.MethodGet, "/api/session", nil, cookie)
	if rec.Code != http.StatusOK {
		t.Errorf("the session ended on turn-off: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), `"second_factor":false`) {
		t.Errorf("the session answer still says the factor is on: %s", rec.Body.String())
	}

	// Off now: a 404, and the spent recovery codes went with the factor.
	rec = do(e, http.MethodPost, "/api/account/second-factor/disable",
		map[string]string{"current_password": goodPassword, "code": codes[1]}, cookie)
	if rec.Code != http.StatusNotFound {
		t.Errorf("disable while off: expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}

	// An app code turns it off too.
	secret, _, cookie = turnOn(t, e, h, "alice")
	code := accounts.TOTPCode(secret, accounts.TimeStep(time.Now())+1)
	rec = do(e, http.MethodPost, "/api/account/second-factor/disable",
		map[string]string{"current_password": goodPassword, "code": code}, cookie)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("disable with an app code: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// TestListAccounts_ShowsTheSecondFactor: the admin's accounts list says who
// has it on.
func TestListAccounts_ShowsTheSecondFactor(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, false)
	admin := signIn(t, e, "alice", goodPassword)

	rec := do(e, http.MethodGet, "/api/accounts", nil, admin)
	if rec.Code != http.StatusOK {
		t.Fatalf("accounts: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), `"second_factor":false`) {
		t.Errorf("the list does not carry the second factor: %s", rec.Body.String())
	}

	// Bob turns his on; the list says so.
	turnOn(t, e, h, "bob")
	rec = do(e, http.MethodGet, "/api/accounts", nil, admin)
	if !strings.Contains(rec.Body.String(), `"second_factor":true`) {
		t.Errorf("the list does not show bob's second factor: %s", rec.Body.String())
	}
}
