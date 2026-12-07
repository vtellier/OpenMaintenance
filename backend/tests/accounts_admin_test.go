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
