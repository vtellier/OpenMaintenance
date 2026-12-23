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
		{"account remove-second-factor", []string{"account", "remove-second-factor", "alice"}, Command{Kind: RemoveSecondFactor, Username: "alice"}, nil},

		// Issue #304: a username may start with "-" (doc/accounts.md), and
		// these two commands take no flag.
		{"reset-password, a username starting with -", []string{"account", "reset-password", "-bob"}, Command{Kind: ResetPassword, Username: "-bob"}, nil},
		{"remove-second-factor, a username starting with -", []string{"account", "remove-second-factor", "-bob"}, Command{Kind: RemoveSecondFactor, Username: "-bob"}, nil},
		{"reset-password -h", []string{"account", "reset-password", "-h"}, Command{}, ErrUsage},
		{"reset-password --help", []string{"account", "reset-password", "--help"}, Command{}, ErrUsage},
		{"remove-second-factor -h", []string{"account", "remove-second-factor", "-h"}, Command{}, ErrUsage},
		{"remove-second-factor --help", []string{"account", "remove-second-factor", "--help"}, Command{}, ErrUsage},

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
		{"account remove-second-factor without a username", []string{"account", "remove-second-factor"}, Command{}, ErrUsage},
		{"account remove-second-factor with two usernames", []string{"account", "remove-second-factor", "alice", "bob"}, Command{}, ErrUsage},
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

	err := Execute(Command{Kind: AddAccount, Username: "Alice", Admin: true}, database, 3001, nil, time.Now(), &out)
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
	if err := Execute(Command{Kind: AddAccount, Username: "alice"}, database, 3001, nil, time.Now(), &out); err != nil {
		t.Fatal(err)
	}
	out.Reset()
	if err := Execute(Command{Kind: AddAccount, Username: "bob"}, database, 3001, nil, time.Now(), &out); err != nil {
		t.Fatal(err)
	}
	if first := strings.SplitN(out.String(), "\n", 2)[0]; first != `Account "bob" created.` {
		t.Errorf("first line = %q", first)
	}
}

func TestExecute_ResetPasswordPrintsANewLink(t *testing.T) {
	database := testDB(t)
	var out bytes.Buffer
	if err := Execute(Command{Kind: AddAccount, Username: "alice"}, database, 3001, nil, time.Now(), &out); err != nil {
		t.Fatal(err)
	}
	out.Reset()

	if err := Execute(Command{Kind: ResetPassword, Username: "ALICE"}, database, 8080, nil, time.Now(), &out); err != nil {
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
	if err := Execute(Command{Kind: AddAccount, Username: "alice"}, database, 3001, nil, time.Now(), &out); err != nil {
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
			err := Execute(tt.cmd, database, 3001, nil, time.Now(), &out)
			if !errors.Is(err, tt.want) {
				t.Errorf("err = %v, want %v", err, tt.want)
			}
			if out.Len() != 0 {
				t.Errorf("printed %q on failure, want nothing", out.String())
			}
		})
	}
}

// Issue #227: with server.hostnames, the link carries the first name.
func TestExecute_LinkUsesTheFirstHostname(t *testing.T) {
	tests := []struct {
		name      string
		hostnames []string
		port      int
		wantBase  string
	}{
		{"name without a dot is local", []string{"boat"}, 3001, "http://boat:3001"},
		{"dot local", []string{"boat.local"}, 3001, "http://boat.local:3001"},
		{"dot lan", []string{"boat.lan"}, 8080, "http://boat.lan:8080"},
		{"dot internal", []string{"boat.internal"}, 3001, "http://boat.internal:3001"},
		{"dot home.arpa", []string{"boat.home.arpa"}, 3001, "http://boat.home.arpa:3001"},
		{"upper case is compared without case", []string{"Boat.LOCAL"}, 3001, "http://Boat.LOCAL:3001"},
		{"IPv4 address is local", []string{"192.168.1.20"}, 3001, "http://192.168.1.20:3001"},
		{"IPv6 address is local, in brackets", []string{"2001:db8::1"}, 8080, "http://[2001:db8::1]:8080"},
		{"public name gets https and no port", []string{"maintenance.example.com"}, 3001, "https://maintenance.example.com"},
		{"only the first name counts", []string{"maintenance.example.com", "boat.local"}, 3001, "https://maintenance.example.com"},
		{"a name that merely contains local is public", []string{"mylocal.example.com"}, 3001, "https://mylocal.example.com"},
		{"a name that merely ends like local is public", []string{"boat.notlocal"}, 3001, "https://boat.notlocal"},
	}
	for _, tt := range tests {
		for _, cmd := range []Command{{Kind: AddAccount, Username: "alice"}, {Kind: ResetPassword, Username: "alice"}} {
			t.Run(tt.name, func(t *testing.T) {
				database := testDB(t)
				var out bytes.Buffer
				if cmd.Kind == ResetPassword {
					if err := Execute(Command{Kind: AddAccount, Username: "alice"}, database, tt.port, nil, time.Now(), &out); err != nil {
						t.Fatal(err)
					}
					out.Reset()
				}
				if err := Execute(cmd, database, tt.port, tt.hostnames, time.Now(), &out); err != nil {
					t.Fatalf("Execute: %v", err)
				}
				m := regexp.MustCompile(`\n  (\S+)/set-password#([A-Za-z0-9_-]{43})\n$`).FindStringSubmatch(out.String())
				if m == nil {
					t.Fatalf("no link at the end of the output:\n%s", out.String())
				}
				if m[1] != tt.wantBase {
					t.Errorf("link base = %q, want %q", m[1], tt.wantBase)
				}
				if strings.Contains(out.String(), "<your address>") || strings.Contains(out.String(), "localhost") {
					t.Errorf("the placeholder must not appear when a name is listed:\n%s", out.String())
				}
			})
		}
	}
}

// Issue #236: `account remove-second-factor` is for a lost phone: it removes
// the account's second factor, ends every session, and says so. An account
// without one changes nothing and says so (doc/accounts.md, "Server
// commands").
func TestExecute_RemoveSecondFactor(t *testing.T) {
	database := testDB(t)
	acc, _, err := db.AddAccount(database, "Alice", false, time.Now())
	if err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	secret, err := accounts.NewTOTPSecret()
	if err != nil {
		t.Fatalf("NewTOTPSecret: %v", err)
	}
	now := time.Now()
	if err := db.StartSecondFactorSetup(database, acc.ID, secret, now); err != nil {
		t.Fatalf("StartSecondFactorSetup: %v", err)
	}
	if err := db.ConfirmSecondFactor(database, acc.ID, 0, 1, now, []string{accounts.HashRecoveryCode("k7qm2-x9cfd")}); err != nil {
		t.Fatalf("ConfirmSecondFactor: %v", err)
	}
	if _, _, err := db.CreateSession(database, acc.ID, now); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	var out bytes.Buffer
	if err := Execute(Command{Kind: RemoveSecondFactor, Username: "alice"}, database, 3001, nil, time.Now(), &out); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	want := `Second factor removed for "alice". All its sessions have ended.
alice signs in with the password alone, and can turn it on again in Settings.
`
	if out.String() != want {
		t.Errorf("output:\n%s\nwant:\n%s", out.String(), want)
	}
	var sessions int
	if err := database.QueryRow(`SELECT COUNT(*) FROM sessions`).Scan(&sessions); err != nil || sessions != 0 {
		t.Errorf("sessions after the removal = %d (err %v), want 0", sessions, err)
	}

	// An account without one: nothing changes, and it says so with no error.
	var again bytes.Buffer
	if err := Execute(Command{Kind: RemoveSecondFactor, Username: "alice"}, database, 3001, nil, time.Now(), &again); err != nil {
		t.Fatalf("Execute again: %v", err)
	}
	if want, got := "alice has no second factor.\n", again.String(); got != want {
		t.Errorf("output:\n%s\nwant:\n%s", got, want)
	}

	// An unknown account is an error, as the other commands'.
	var unknown bytes.Buffer
	if err := Execute(Command{Kind: RemoveSecondFactor, Username: "nobody"}, database, 3001, nil, time.Now(), &unknown); err == nil {
		t.Error("an unknown account gave no error")
	}
}
