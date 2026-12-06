package cli

import (
	"bytes"
	"database/sql"
	"errors"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/accounts"
	"github.com/vtellier/OpenMaintenance/internal/db"
)

// Issue #45: no argument starts the server; `account add` and
// `account reset-password` are the only commands; anything else is a usage
// error (exit status 2), before the database is opened.
func TestParse(t *testing.T) {
	tests := []struct {
		name string
		args []string
		want Command
		err  error
	}{
		{"no argument starts the server", nil, Command{Kind: Serve}, nil},
		{"account add", []string{"account", "add", "alice"}, Command{Kind: AddAccount, Username: "alice"}, nil},
		{"account add --admin", []string{"account", "add", "alice", "--admin"}, Command{Kind: AddAccount, Username: "alice", Admin: true}, nil},
		{"account add, --admin first", []string{"account", "add", "--admin", "alice"}, Command{Kind: AddAccount, Username: "alice", Admin: true}, nil},
		{"account reset-password", []string{"account", "reset-password", "alice"}, Command{Kind: ResetPassword, Username: "alice"}, nil},
		{"the username is kept as typed", []string{"account", "add", "Alice"}, Command{Kind: AddAccount, Username: "Alice"}, nil},

		{"--version", []string{"--version"}, Command{}, ErrUsage},
		{"--help", []string{"--help"}, Command{}, ErrUsage},
		{"a typo", []string{"acount", "add", "alice"}, Command{}, ErrUsage},
		{"a stray argument after the server's no-argument form", []string{"serve"}, Command{}, ErrUsage},
		{"account alone", []string{"account"}, Command{}, ErrUsage},
		{"account with an unknown action", []string{"account", "remove", "alice"}, Command{}, ErrUsage},
		{"account add without a username", []string{"account", "add"}, Command{}, ErrUsage},
		{"account add --admin without a username", []string{"account", "add", "--admin"}, Command{}, ErrUsage},
		{"account add with two usernames", []string{"account", "add", "alice", "bob"}, Command{}, ErrUsage},
		{"account add with an unknown flag", []string{"account", "add", "alice", "--root"}, Command{}, ErrUsage},
		{"account add with --admin twice", []string{"account", "add", "alice", "--admin", "--admin"}, Command{}, ErrUsage},
		{"account add with an empty username", []string{"account", "add", ""}, Command{}, ErrUsage},
		{"account reset-password without a username", []string{"account", "reset-password"}, Command{}, ErrUsage},
		{"account reset-password with --admin", []string{"account", "reset-password", "alice", "--admin"}, Command{}, ErrUsage},
		{"account reset-password with two usernames", []string{"account", "reset-password", "alice", "bob"}, Command{}, ErrUsage},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := Parse(tt.args)
			if !errors.Is(err, tt.err) || !reflect.DeepEqual(got, tt.want) {
				t.Errorf("Parse(%q) = %+v, %v; want %+v, %v", tt.args, got, err, tt.want, tt.err)
			}
		})
	}
}

func TestUsage_NamesEveryCommand(t *testing.T) {
	for _, want := range []string{"openmaintenance account add <username> [--admin]", "openmaintenance account reset-password <username>"} {
		if !strings.Contains(Usage, want) {
			t.Errorf("usage lacks %q:\n%s", want, Usage)
		}
	}
}

func testDB(t *testing.T) *sql.DB {
	t.Helper()
	database, err := db.InitDB(filepath.Join(t.TempDir(), "maintenance.db"), "test", db.BackupConfig{})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	t.Cleanup(func() { database.Close() })
	return database
}

var linkRE = regexp.MustCompile(`<your address>/set-password#([A-Za-z0-9_-]{43})\n`)

// linkTokenIn returns the token of the set-password link printed in out, and
// checks that the link is the one stored for username.
func linkTokenIn(t *testing.T, database *sql.DB, out, username string) string {
	t.Helper()
	m := linkRE.FindStringSubmatch(out)
	if m == nil {
		t.Fatalf("no set-password link in the output:\n%s", out)
	}
	var n int
	err := database.QueryRow(
		`SELECT COUNT(*) FROM password_links l JOIN accounts a ON a.id = l.account_id WHERE a.username = ? AND l.token_hash = ?`,
		username, accounts.HashToken(m[1])).Scan(&n)
	if err != nil || n != 1 {
		t.Errorf("the printed link is not stored for %s (count %d, err %v)", username, n, err)
	}
	return m[1]
}

// Issue #45: `account add` prints the account and its set-password link.
func TestExecute_AddAccountPrintsTheLink(t *testing.T) {
	database := testDB(t)
	var out bytes.Buffer

	err := Execute(Command{Kind: AddAccount, Username: "Alice", Admin: true}, database, 3001, time.Now(), &out)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	token := linkTokenIn(t, database, out.String(), "alice")
	want := `Account "alice" created (admin).
To choose a password, open within 24 hours:
  <your address>/set-password#` + token + `
  (e.g. http://localhost:3001/set-password#` + token + `)
`
	if out.String() != want {
		t.Errorf("output:\n%s\nwant:\n%s", out.String(), want)
	}
}

func TestExecute_AddAccountThatIsNotAdmin(t *testing.T) {
	database := testDB(t)
	var out bytes.Buffer
	if err := Execute(Command{Kind: AddAccount, Username: "alice"}, database, 3001, time.Now(), &out); err != nil {
		t.Fatal(err)
	}
	out.Reset()
	if err := Execute(Command{Kind: AddAccount, Username: "bob"}, database, 3001, time.Now(), &out); err != nil {
		t.Fatal(err)
	}
	if first := strings.SplitN(out.String(), "\n", 2)[0]; first != `Account "bob" created.` {
		t.Errorf("first line = %q", first)
	}
}

func TestExecute_ResetPasswordPrintsANewLink(t *testing.T) {
	database := testDB(t)
	var out bytes.Buffer
	if err := Execute(Command{Kind: AddAccount, Username: "alice"}, database, 3001, time.Now(), &out); err != nil {
		t.Fatal(err)
	}
	out.Reset()

	if err := Execute(Command{Kind: ResetPassword, Username: "ALICE"}, database, 8080, time.Now(), &out); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	token := linkTokenIn(t, database, out.String(), "alice")
	want := `Password of account "alice" reset: it no longer works and its sessions are ended.
To choose a new password, open within 24 hours:
  <your address>/set-password#` + token + `
  (e.g. http://localhost:8080/set-password#` + token + `)
`
	if out.String() != want {
		t.Errorf("output:\n%s\nwant:\n%s", out.String(), want)
	}
}

// Issue #45: errors are returned, for the caller to print with exit status 1.
func TestExecute_Errors(t *testing.T) {
	database := testDB(t)
	var out bytes.Buffer
	if err := Execute(Command{Kind: AddAccount, Username: "alice"}, database, 3001, time.Now(), &out); err != nil {
		t.Fatal(err)
	}
	out.Reset()

	tests := []struct {
		name string
		cmd  Command
		want error
	}{
		{"taken username", Command{Kind: AddAccount, Username: "ALICE"}, db.ErrUsernameTaken},
		{"invalid username", Command{Kind: AddAccount, Username: "a b"}, accounts.ErrInvalidUsername},
		{"unknown username", Command{Kind: ResetPassword, Username: "nobody"}, db.ErrAccountNotFound},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := Execute(tt.cmd, database, 3001, time.Now(), &out)
			if !errors.Is(err, tt.want) {
				t.Errorf("err = %v, want %v", err, tt.want)
			}
			if out.Len() != 0 {
				t.Errorf("printed %q on failure, want nothing", out.String())
			}
		})
	}
}
