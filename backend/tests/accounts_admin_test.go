package tests

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/db"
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
