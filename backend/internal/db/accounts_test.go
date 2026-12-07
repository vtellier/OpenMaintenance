package db

import (
	"database/sql"
	"errors"
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/accounts"
)

func openTestDB(t *testing.T) *sql.DB {
	t.Helper()
	database, err := InitDB(filepath.Join(t.TempDir(), "maintenance.db"), "test", BackupConfig{})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	t.Cleanup(func() { database.Close() })
	return database
}

func countRows(t *testing.T, database *sql.DB, query string, args ...any) int {
	t.Helper()
	var n int
	if err := database.QueryRow(query, args...).Scan(&n); err != nil {
		t.Fatalf("%s: %v", query, err)
	}
	return n
}

// Issue #45: `account add` creates the account without a password, and a
// set-password link valid for 24 hours.
func TestAddAccount_CreatesAccountAndLink(t *testing.T) {
	database := openTestDB(t)
	now := time.Now()

	acc, token, err := AddAccount(database, "Alice", true, now)
	if err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	if acc.Username != "alice" || !acc.Admin {
		t.Errorf("account = %+v, want username alice, admin", acc)
	}

	var hash string
	var admin bool
	if err := database.QueryRow(`SELECT password_hash, admin FROM accounts WHERE username = 'alice'`).Scan(&hash, &admin); err != nil {
		t.Fatalf("read account: %v", err)
	}
	if hash != "" || !admin {
		t.Errorf("stored password_hash=%q admin=%v, want no password and admin", hash, admin)
	}

	var linkHash string
	var expires time.Time
	if err := database.QueryRow(`SELECT token_hash, expires_at FROM password_links WHERE account_id = ?`, acc.ID).Scan(&linkHash, &expires); err != nil {
		t.Fatalf("read link: %v", err)
	}
	if linkHash != accounts.HashToken(token) || linkHash == token {
		t.Errorf("stored link hash = %q, want the hash of the token, never the token", linkHash)
	}
	if d := expires.Sub(now); d < 24*time.Hour-time.Second || d > 24*time.Hour+time.Second {
		t.Errorf("link valid for %v, want 24h", d)
	}
}

func TestAddAccount_UsernameErrors(t *testing.T) {
	database := openTestDB(t)
	if _, _, err := AddAccount(database, "alice", false, time.Now()); err != nil {
		t.Fatalf("first: %v", err)
	}
	tests := []struct {
		name     string
		username string
		want     error
	}{
		{"taken", "alice", ErrUsernameTaken},
		{"taken, whatever the case", "ALICE", ErrUsernameTaken},
		{"invalid", "a b", accounts.ErrInvalidUsername},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if _, _, err := AddAccount(database, tt.username, false, time.Now()); !errors.Is(err, tt.want) {
				t.Errorf("err = %v, want %v", err, tt.want)
			}
		})
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM accounts`); n != 1 {
		t.Errorf("%d accounts, want 1: a refused add must leave nothing behind", n)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM password_links`); n != 1 {
		t.Errorf("%d links, want 1: a refused add must leave nothing behind", n)
	}
}

// Issue #45: the first account is an admin, with or without --admin; later
// ones only with it.
func TestAddAccount_FirstAccountIsAdmin(t *testing.T) {
	database := openTestDB(t)
	first, _, _ := AddAccount(database, "alice", false, time.Now())
	second, _, _ := AddAccount(database, "bob", false, time.Now())
	third, _, _ := AddAccount(database, "carol", true, time.Now())
	if !first.Admin || second.Admin || !third.Admin {
		t.Errorf("admin: first=%v second=%v third=%v, want true false true", first.Admin, second.Admin, third.Admin)
	}
}

// Issue #45: resetting clears the password, ends every session and cancels
// the previous link, so the old password stops working at once.
func TestResetPassword(t *testing.T) {
	database := openTestDB(t)
	now := time.Now()
	acc, oldToken, _ := AddAccount(database, "alice", true, now)
	other, _, _ := AddAccount(database, "bob", false, now)
	for _, id := range []int64{acc.ID, other.ID} {
		if _, err := database.Exec(`UPDATE accounts SET password_hash = 'x' WHERE id = ?`, id); err != nil {
			t.Fatal(err)
		}
		if _, err := database.Exec(
			`INSERT INTO sessions (account_id, token_hash, expires_at) VALUES (?, ?, ?)`,
			id, fmt.Sprintf("session-%d", id), now.Add(time.Hour)); err != nil {
			t.Fatal(err)
		}
	}

	got, token, expiresAt, err := ResetPassword(database, "ALICE", now)
	if err != nil {
		t.Fatalf("ResetPassword: %v", err)
	}
	if got.ID != acc.ID || got.Username != "alice" || !got.Admin {
		t.Errorf("account = %+v, want alice", got)
	}
	if want := now.UTC().Add(PasswordLinkValidity); !expiresAt.Equal(want) {
		t.Errorf("expiresAt = %v, want %v", expiresAt, want)
	}

	if hash := scanString(t, database, `SELECT password_hash FROM accounts WHERE id = ?`, acc.ID); hash != "" {
		t.Errorf("password_hash = %q, want it cleared", hash)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM sessions WHERE account_id = ?`, acc.ID); n != 0 {
		t.Errorf("%d sessions left for alice, want 0", n)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM sessions WHERE account_id = ?`, other.ID); n != 1 {
		t.Errorf("bob has %d sessions, want 1: only alice's end", n)
	}
	if hash := scanString(t, database, `SELECT password_hash FROM accounts WHERE id = ?`, other.ID); hash != "x" {
		t.Errorf("bob's password_hash = %q, want it untouched", hash)
	}

	if n := countRows(t, database, `SELECT COUNT(*) FROM password_links WHERE account_id = ?`, acc.ID); n != 1 {
		t.Errorf("alice has %d links, want 1: the new one cancels the previous", n)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM password_links WHERE token_hash = ?`, accounts.HashToken(oldToken)); n != 0 {
		t.Errorf("the previous link still exists")
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM password_links WHERE token_hash = ? AND expires_at > ?`, accounts.HashToken(token), now.UTC().Add(23*time.Hour)); n != 1 {
		t.Errorf("the new link is not stored with a 24h validity")
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM password_links WHERE account_id = ?`, other.ID); n != 1 {
		t.Errorf("bob's link was touched")
	}
}

func TestResetPassword_UnknownAccount(t *testing.T) {
	database := openTestDB(t)
	if _, _, _, err := ResetPassword(database, "nobody", time.Now()); !errors.Is(err, ErrAccountNotFound) {
		t.Errorf("err = %v, want ErrAccountNotFound", err)
	}
	if _, _, _, err := ResetPassword(database, "a b", time.Now()); !errors.Is(err, ErrAccountNotFound) {
		t.Errorf("invalid username: err = %v, want ErrAccountNotFound", err)
	}
}

func scanString(t *testing.T, database *sql.DB, query string, args ...any) string {
	t.Helper()
	var s string
	if err := database.QueryRow(query, args...).Scan(&s); err != nil {
		t.Fatalf("%s: %v", query, err)
	}
	return s
}
