package tests

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
)

// accountRow is one entry of GET /api/accounts.
type accountRow struct {
	Username    string     `json:"username"`
	Admin       bool       `json:"admin"`
	CreatedAt   time.Time  `json:"created_at"`
	LastSeenAt  *time.Time `json:"last_seen_at"`
	PasswordSet bool       `json:"password_set"`
}

func listAccounts(t *testing.T, rec *httptest.ResponseRecorder) []accountRow {
	t.Helper()
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/accounts: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	var rows []accountRow
	if err := json.Unmarshal(rec.Body.Bytes(), &rows); err != nil {
		t.Fatalf("body is not a list of accounts: %q", rec.Body.String())
	}
	return rows
}

// Issue #226: GET /api/accounts lists every account, by username, with its
// admin flag, creation, last seen (null before the first sign-in) and whether
// its password is chosen.
func TestListAccounts_EveryAccountByUsername(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "carol", goodPassword, true)
	seedAccount(t, h, "alice", goodPassword, false)
	// bob has no password yet: only his set-password link exists.
	if _, _, err := db.AddAccount(h.DB, "Bob", false, time.Now()); err != nil {
		t.Fatal(err)
	}
	admin := signIn(t, e, "carol", goodPassword)

	rows := listAccounts(t, do(e, http.MethodGet, "/api/accounts", nil, admin))

	if len(rows) != 3 {
		t.Fatalf("got %d accounts, want 3: %+v", len(rows), rows)
	}
	for i, want := range []struct {
		username           string
		admin, passwordSet bool
		wantSeen           bool
	}{
		{"alice", false, true, false},
		{"bob", false, false, false},
		{"carol", true, true, true},
	} {
		got := rows[i]
		if got.Username != want.username || got.Admin != want.admin ||
			got.PasswordSet != want.passwordSet || (got.LastSeenAt != nil) != want.wantSeen {
			t.Errorf("row %d = %+v, want %+v", i, got, want)
		}
		if got.CreatedAt.IsZero() {
			t.Errorf("row %d has no created_at", i)
		}
	}
}

var accountRoutes = []struct {
	method, path string
	body         any
}{
	{http.MethodGet, "/api/accounts", nil},
	{http.MethodPut, "/api/accounts/bob/admin", map[string]bool{"admin": true}},
	{http.MethodPost, "/api/accounts/bob/password-link", nil},
	{http.MethodDelete, "/api/accounts/bob", nil},
}

// Issue #226: the account routes answer 401 on an open instance and without
// a session, and 403 "admin only" to an account that is not an admin, before
// touching anything.
func TestAccountRoutes_AdminOnly(t *testing.T) {
	e, h, _ := newTestServer(t)

	for _, r := range accountRoutes {
		t.Run("open instance "+r.method+" "+r.path, func(t *testing.T) {
			if rec := do(e, r.method, r.path, r.body); rec.Code != http.StatusUnauthorized {
				t.Errorf("got %d (%s), want 401", rec.Code, rec.Body.String())
			}
		})
	}

	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, false)
	member := signIn(t, e, "bob", goodPassword)

	for _, r := range accountRoutes {
		t.Run("no session "+r.method+" "+r.path, func(t *testing.T) {
			if rec := do(e, r.method, r.path, r.body); rec.Code != http.StatusUnauthorized {
				t.Errorf("got %d (%s), want 401", rec.Code, rec.Body.String())
			}
		})
		t.Run("not an admin "+r.method+" "+r.path, func(t *testing.T) {
			rec := do(e, r.method, r.path, r.body, member)
			if rec.Code != http.StatusForbidden || errorOf(t, rec) != "admin only" {
				t.Errorf("got %d %s, want 403 admin only", rec.Code, rec.Body.String())
			}
		})
	}

	// Nothing changed: bob is still there, and still not an admin.
	var admin bool
	if err := h.DB.QueryRow(`SELECT admin FROM accounts WHERE username = 'bob'`).Scan(&admin); err != nil || admin {
		t.Errorf("bob: admin = %v, err = %v, want an account that is not an admin", admin, err)
	}
}

func adminFlagOf(t *testing.T, h *handlers.Handler, username string) bool {
	t.Helper()
	var admin bool
	if err := h.DB.QueryRow(`SELECT admin FROM accounts WHERE username = ?`, username).Scan(&admin); err != nil {
		t.Fatalf("read the admin flag of %s: %v", username, err)
	}
	return admin
}

// Issue #226: PUT /api/accounts/{username}/admin makes an account admin or
// removes the flag; it takes effect on the account's next request.
func TestSetAccountAdmin_MakeAndRemove(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, false)
	alice := signIn(t, e, "alice", goodPassword)
	bob := signIn(t, e, "bob", goodPassword)

	if rec := do(e, http.MethodGet, "/api/accounts", nil, bob); rec.Code != http.StatusForbidden {
		t.Fatalf("before: got %d, want 403", rec.Code)
	}
	// The username is accepted in any case.
	if rec := do(e, http.MethodPut, "/api/accounts/BoB/admin", map[string]bool{"admin": true}, alice); rec.Code != http.StatusNoContent {
		t.Fatalf("make admin: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	if !adminFlagOf(t, h, "bob") {
		t.Error("bob is not an admin after being made one")
	}
	if rec := do(e, http.MethodGet, "/api/accounts", nil, bob); rec.Code != http.StatusOK {
		t.Errorf("bob's next request: got %d (%s), want 200", rec.Code, rec.Body.String())
	}

	if rec := do(e, http.MethodPut, "/api/accounts/bob/admin", map[string]bool{"admin": false}, alice); rec.Code != http.StatusNoContent {
		t.Fatalf("remove admin: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	if adminFlagOf(t, h, "bob") {
		t.Error("bob is still an admin after the flag was removed")
	}
	if rec := do(e, http.MethodGet, "/api/accounts", nil, bob); rec.Code != http.StatusForbidden {
		t.Errorf("bob's next request: got %d (%s), want 403", rec.Code, rec.Body.String())
	}
}

// Issue #226: an admin never changes their own flag in the app (400), and an
// unknown or invalid username is a 404; nothing changes.
func TestSetAccountAdmin_Refusals(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, true)
	alice := signIn(t, e, "alice", goodPassword)

	tests := []struct {
		name, path string
		body       any
		want       int
	}{
		{"own account", "/api/accounts/alice/admin", map[string]bool{"admin": false}, http.StatusBadRequest},
		{"own account in another case", "/api/accounts/ALICE/admin", map[string]bool{"admin": false}, http.StatusBadRequest},
		{"unknown username", "/api/accounts/nobody/admin", map[string]bool{"admin": true}, http.StatusNotFound},
		{"invalid username", "/api/accounts/a%20b/admin", map[string]bool{"admin": true}, http.StatusNotFound},
		{"body is not a flag", "/api/accounts/bob/admin", map[string]string{"admin": "yes"}, http.StatusBadRequest},
		{"no body", "/api/accounts/bob/admin", nil, http.StatusBadRequest},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rec := do(e, http.MethodPut, tt.path, tt.body, alice)
			if rec.Code != tt.want || errorOf(t, rec) == "" {
				t.Errorf("got %d (%s), want %d with a reason", rec.Code, rec.Body.String(), tt.want)
			}
		})
	}
	if !adminFlagOf(t, h, "alice") || !adminFlagOf(t, h, "bob") {
		t.Error("a refused request changed an admin flag")
	}
}

// Issue #226: the check that the instance keeps an admin runs in the same
// transaction as the change. Two admins who remove each other's flag, both
// authorised before either change landed, cannot both succeed: the second is
// refused with the spec's message and changes nothing.
func TestSetAccountAdmin_LastAdminIsKept(t *testing.T) {
	_, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, true)

	if err := db.SetAccountAdmin(h.DB, "bob", false); err != nil {
		t.Fatalf("alice removes bob's flag: %v", err)
	}
	err := db.SetAccountAdmin(h.DB, "alice", false)
	if !errors.Is(err, db.ErrLastAdmin) || err.Error() != "The instance needs at least one admin." {
		t.Fatalf("bob removes alice's flag: got %v, want ErrLastAdmin", err)
	}
	if !adminFlagOf(t, h, "alice") {
		t.Error("alice lost the flag although she was the last admin")
	}
}

// Issue #226: removing an admin's flag and removing an admin at the same time
// from two sessions leaves one admin and answers 409 or 403 to the other.
func TestSetAccountAdmin_TwoAdminsAtOnce(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, true)
	cookies := map[string]*http.Cookie{
		"alice": signIn(t, e, "alice", goodPassword),
		"bob":   signIn(t, e, "bob", goodPassword),
	}

	codes := make(chan int, 2)
	start := make(chan struct{})
	for actor, other := range map[string]string{"alice": "bob", "bob": "alice"} {
		go func() {
			<-start
			codes <- do(e, http.MethodPut, "/api/accounts/"+other+"/admin", map[string]bool{"admin": false}, cookies[actor]).Code
		}()
	}
	close(start)
	first, second := <-codes, <-codes

	if first != http.StatusNoContent && second != http.StatusNoContent || first == second {
		t.Errorf("answers %d and %d, want one 204 and one refusal", first, second)
	}
	for _, c := range []int{first, second} {
		if c != http.StatusNoContent && c != http.StatusConflict && c != http.StatusForbidden {
			t.Errorf("a refusal answered %d, want 409 or 403", c)
		}
	}
	if adminFlagOf(t, h, "alice") == adminFlagOf(t, h, "bob") {
		t.Error("the instance must keep exactly one of the two as admin")
	}
}
