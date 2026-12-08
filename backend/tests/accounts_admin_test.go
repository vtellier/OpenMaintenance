package tests

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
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
		t.Fatalf("before: got %d (%s), want 403", rec.Code, rec.Body.String())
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
		wantError  string
	}{
		{"own account", "/api/accounts/alice/admin", map[string]bool{"admin": false}, http.StatusBadRequest, "You cannot do this to your own account."},
		{"own account in another case", "/api/accounts/ALICE/admin", map[string]bool{"admin": false}, http.StatusBadRequest, "You cannot do this to your own account."},
		{"unknown username", "/api/accounts/nobody/admin", map[string]bool{"admin": true}, http.StatusNotFound, "No such account."},
		{"invalid username", "/api/accounts/a%20b/admin", map[string]bool{"admin": true}, http.StatusNotFound, "No such account."},
		{"body is not a flag", "/api/accounts/bob/admin", map[string]string{"admin": "yes"}, http.StatusBadRequest, "invalid request body"},
		{"no body", "/api/accounts/bob/admin", nil, http.StatusBadRequest, "invalid request body"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rec := do(e, http.MethodPut, tt.path, tt.body, alice)
			if rec.Code != tt.want || errorOf(t, rec) != tt.wantError {
				t.Errorf("got %d (%s), want %d %q", rec.Code, rec.Body.String(), tt.want, tt.wantError)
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

// resetLink asks for a set-password link for the account and returns its
// token and expiry.
func resetLink(t *testing.T, e *echo.Echo, username string, admin *http.Cookie) (string, time.Time) {
	t.Helper()
	rec := do(e, http.MethodPost, "/api/accounts/"+username+"/password-link", nil, admin)
	if rec.Code != http.StatusOK {
		t.Fatalf("password-link of %s: got %d (%s), want 200", username, rec.Code, rec.Body.String())
	}
	var link struct {
		Token     string    `json:"token"`
		ExpiresAt time.Time `json:"expires_at"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &link); err != nil || link.Token == "" {
		t.Fatalf("body is not a link: %q", rec.Body.String())
	}
	return link.Token, link.ExpiresAt
}

// Issue #226: POST /api/accounts/{username}/password-link does what
// `account reset-password` does: it clears the password, ends every session
// and creates a set-password link valid 24 hours, which cancels the previous.
func TestCreateAccountPasswordLink_ResetsThePassword(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, false)
	alice := signIn(t, e, "alice", goodPassword)
	bob := signIn(t, e, "bob", goodPassword)

	first, _ := resetLink(t, e, "BOB", alice) // any case

	if rec := do(e, http.MethodPost, "/api/session", map[string]string{"username": "bob", "password": goodPassword}); rec.Code != http.StatusUnauthorized {
		t.Errorf("sign in with the old password: got %d (%s), want 401", rec.Code, rec.Body.String())
	}
	if rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, bob); rec.Code != http.StatusUnauthorized {
		t.Errorf("bob's old session: got %d (%s), want 401", rec.Code, rec.Body.String())
	}
	// Alice, the admin who acted, is untouched.
	if rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, alice); rec.Code != http.StatusOK {
		t.Errorf("alice's session: got %d (%s), want 200", rec.Code, rec.Body.String())
	}

	before := time.Now()
	second, expiresAt := resetLink(t, e, "bob", alice)
	if d := expiresAt.Sub(before); d < 24*time.Hour-time.Minute || d > 24*time.Hour+time.Minute {
		t.Errorf("link expires in %v, want 24 hours", d)
	}
	if rec := do(e, http.MethodPost, "/api/set-password/lookup", map[string]string{"token": second}); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"bob"`) {
		t.Errorf("lookup of the new link: got %d (%s), want 200 for bob", rec.Code, rec.Body.String())
	}
	if rec := do(e, http.MethodPost, "/api/set-password/lookup", map[string]string{"token": first}); rec.Code != http.StatusNotFound {
		t.Errorf("lookup of the cancelled link: got %d (%s), want 404", rec.Code, rec.Body.String())
	}
}

// Issue #226: resetting one's own password through the admin route is a 400,
// an unknown or invalid username a 404; nothing changes.
func TestCreateAccountPasswordLink_Refusals(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	alice := signIn(t, e, "alice", goodPassword)

	for _, tt := range []struct {
		name, path string
		want       int
		wantError  string
	}{
		{"own account", "/api/accounts/Alice/password-link", http.StatusBadRequest, "You cannot do this to your own account."},
		{"unknown username", "/api/accounts/nobody/password-link", http.StatusNotFound, "No such account."},
		{"invalid username", "/api/accounts/a%20b/password-link", http.StatusNotFound, "No such account."},
	} {
		t.Run(tt.name, func(t *testing.T) {
			rec := do(e, http.MethodPost, tt.path, nil, alice)
			if rec.Code != tt.want || errorOf(t, rec) != tt.wantError {
				t.Errorf("got %d (%s), want %d %q", rec.Code, rec.Body.String(), tt.want, tt.wantError)
			}
		})
	}
	if rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, alice); rec.Code != http.StatusOK {
		t.Errorf("alice's session after the refusals: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	signIn(t, e, "alice", goodPassword) // her password still works
}

func countOf(t *testing.T, h *handlers.Handler, query string, args ...any) int {
	t.Helper()
	var n int
	if err := h.DB.QueryRow(query, args...).Scan(&n); err != nil {
		t.Fatalf("%s: %v", query, err)
	}
	return n
}

// Issue #226: DELETE /api/accounts/{username} removes the account, ends its
// sessions and deletes its set-password link; the invites it created stay.
func TestDeleteAccount_RemovesTheAccountAndWhatBelongsToIt(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	bob := seedAccount(t, h, "bob", goodPassword, false)
	seedAccount(t, h, "carol", goodPassword, false)
	alice := signIn(t, e, "alice", goodPassword)
	signIn(t, e, "carol", goodPassword)
	bobCookie := signIn(t, e, "bob", goodPassword)
	signIn(t, e, "bob", goodPassword) // a second session
	// AddAccount left bob's set-password link in place.
	if n := countOf(t, h, `SELECT COUNT(*) FROM password_links WHERE account_id = ?`, bob.ID); n != 1 {
		t.Fatalf("setup: bob has %d links, want 1", n)
	}
	if _, err := h.DB.Exec(`INSERT INTO invites (token_hash, created_by, expires_at) VALUES ('h', ?, ?)`, bob.ID, time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}

	if rec := do(e, http.MethodDelete, "/api/accounts/BOB", nil, alice); rec.Code != http.StatusNoContent {
		t.Fatalf("got %d (%s), want 204", rec.Code, rec.Body.String())
	}

	if n := countOf(t, h, `SELECT COUNT(*) FROM accounts WHERE username = 'bob'`); n != 0 {
		t.Error("bob is still an account")
	}
	if n := countOf(t, h, `SELECT COUNT(*) FROM sessions WHERE account_id = ?`, bob.ID); n != 0 {
		t.Errorf("%d sessions of bob remain", n)
	}
	if n := countOf(t, h, `SELECT COUNT(*) FROM password_links WHERE account_id = ?`, bob.ID); n != 0 {
		t.Errorf("%d set-password links of bob remain", n)
	}
	if n := countOf(t, h, `SELECT COUNT(*) FROM invites WHERE created_by = ?`, bob.ID); n != 1 {
		t.Errorf("%d invites of bob remain, want the 1 he created", n)
	}
	if n := countOf(t, h, `SELECT COUNT(*) FROM sessions`); n != 2 {
		t.Errorf("%d sessions remain, want those of alice and carol only", n)
	}
	if rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, bobCookie); rec.Code != http.StatusUnauthorized {
		t.Errorf("bob's old session: got %d (%s), want 401", rec.Code, rec.Body.String())
	}
	if rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, alice); rec.Code != http.StatusOK {
		t.Errorf("alice's session: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
}

// Issue #226: removing one's own account is a 400, an unknown or invalid
// username a 404; nothing is removed.
func TestDeleteAccount_Refusals(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, false)
	alice := signIn(t, e, "alice", goodPassword)

	for _, tt := range []struct {
		name, path string
		want       int
		wantError  string
	}{
		{"own account", "/api/accounts/ALICE", http.StatusBadRequest, "You cannot do this to your own account."},
		{"unknown username", "/api/accounts/nobody", http.StatusNotFound, "No such account."},
		{"invalid username", "/api/accounts/a%20b", http.StatusNotFound, "No such account."},
	} {
		t.Run(tt.name, func(t *testing.T) {
			rec := do(e, http.MethodDelete, tt.path, nil, alice)
			if rec.Code != tt.want || errorOf(t, rec) != tt.wantError {
				t.Errorf("got %d (%s), want %d %q", rec.Code, rec.Body.String(), tt.want, tt.wantError)
			}
		})
	}
	if n := countOf(t, h, `SELECT COUNT(*) FROM accounts`); n != 2 {
		t.Errorf("%d accounts remain, want 2", n)
	}
}

// Issue #226: removing an account follows the same last-admin rule as the
// flag: two admins who remove each other, both authorised before either
// removal landed, cannot both succeed.
func TestDeleteAccount_LastAdminIsKept(t *testing.T) {
	_, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, true)
	signIn := func(name string) {
		t.Helper()
		acc, _, _, err := db.FindAccountForSignIn(h.DB, name)
		if err != nil {
			t.Fatal(err)
		}
		if _, _, err := db.CreateSession(h.DB, acc.ID, time.Now()); err != nil {
			t.Fatal(err)
		}
	}
	signIn("alice")

	if err := db.DeleteAccount(h.DB, "bob"); err != nil {
		t.Fatalf("alice removes bob: %v", err)
	}
	err := db.DeleteAccount(h.DB, "alice")
	if !errors.Is(err, db.ErrLastAdmin) {
		t.Fatalf("bob removes alice: got %v, want ErrLastAdmin", err)
	}
	if n := countOf(t, h, `SELECT COUNT(*) FROM accounts WHERE username = 'alice'`); n != 1 {
		t.Error("alice was removed although she was the last admin")
	}
	if n := countOf(t, h, `SELECT COUNT(*) FROM sessions`); n != 1 {
		t.Errorf("%d sessions remain, want alice's, kept with her account", n)
	}
}

// Issue #226: an admin removing the other admin while that one removes them,
// at the same moment, leaves exactly one of them.
func TestDeleteAccount_TwoAdminsAtOnce(t *testing.T) {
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
			codes <- do(e, http.MethodDelete, "/api/accounts/"+other, nil, cookies[actor]).Code
		}()
	}
	close(start)
	first, second := <-codes, <-codes

	if first != http.StatusNoContent && second != http.StatusNoContent || first == second {
		t.Errorf("answers %d and %d, want one 204 and one refusal", first, second)
	}
	if n := countOf(t, h, `SELECT COUNT(*) FROM accounts WHERE admin = 1`); n != 1 {
		t.Errorf("%d admins remain, want 1", n)
	}
}
