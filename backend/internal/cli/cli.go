// Package cli is the server's command line: no argument starts the server,
// and `account add` and `account reset-password` manage accounts. See
// doc/accounts.md.
package cli

import (
	"database/sql"
	"errors"
	"fmt"
	"io"
	"net/netip"
	"strings"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/db"
)

// Usage is printed, with exit status 2, for any argument that is not a command.
const Usage = `Usage:
  openmaintenance                                       start the server
  openmaintenance account add <username> [--admin]      create an account and print its set-password link
  openmaintenance account reset-password <username>     clear a password and print a new set-password link
  openmaintenance account remove-second-factor <username> remove a lost second factor and end the account's sessions
`

// linkValidity is how long a set-password link works, as printed.
var linkValidity = fmt.Sprintf("%d hours", int(db.PasswordLinkValidity.Hours()))

// ErrUsage means the arguments are not a command.
var ErrUsage = errors.New("usage")

type Kind int

const (
	Serve Kind = iota + 1
	AddAccount
	ResetPassword
	RemoveSecondFactor
)

// Command is what the arguments ask for. The zero Command is not a command.
type Command struct {
	Kind     Kind
	Username string // as typed
	Admin    bool
}

// Parse reads the arguments after the program name. Anything that is not
// exactly a command gives ErrUsage, so a typo never starts the server.
func Parse(args []string) (Command, error) {
	if len(args) == 0 {
		return Command{Kind: Serve}, nil
	}
	if len(args) < 3 || args[0] != "account" {
		return Command{}, ErrUsage
	}
	rest := args[2:]
	switch args[1] {
	case "add":
		cmd := Command{Kind: AddAccount}
		for _, a := range rest {
			switch {
			case a == "--admin" && !cmd.Admin:
				cmd.Admin = true
			case a != "" && a[0] != '-' && cmd.Username == "":
				cmd.Username = a
			default:
				return Command{}, ErrUsage
			}
		}
		if cmd.Username == "" {
			return Command{}, ErrUsage
		}
		return cmd, nil
	case "reset-password":
		return usernameCommand(ResetPassword, rest)
	case "remove-second-factor":
		return usernameCommand(RemoveSecondFactor, rest)
	}
	return Command{}, ErrUsage
}

// usernameCommand reads the arguments of a command that takes a username and
// no flag, so a username may start with "-". Asking for help gives the usage.
func usernameCommand(kind Kind, args []string) (Command, error) {
	if len(args) != 1 || args[0] == "" || args[0] == "-h" || args[0] == "--help" {
		return Command{}, ErrUsage
	}
	return Command{Kind: kind, Username: args[0]}, nil
}

// Execute runs an account command against the database and prints its result
// to out. port and hostnames are the server's, for the address of the link.
// Nothing is printed when it fails.
func Execute(cmd Command, database *sql.DB, port int, hostnames []string, now time.Time, out io.Writer) error {
	switch cmd.Kind {
	case AddAccount:
		acc, token, err := db.AddAccount(database, cmd.Username, cmd.Admin, now)
		if err != nil {
			return fmt.Errorf("account %q: %w", cmd.Username, err)
		}
		suffix := ""
		if acc.Admin {
			suffix = " (admin)"
		}
		fmt.Fprintf(out, "Account %q created%s.\nTo choose a password, open within %s:\n", acc.Username, suffix, linkValidity)
		printLink(out, token, port, hostnames)
	case ResetPassword:
		acc, token, _, err := db.ResetPassword(database, cmd.Username, now)
		if err != nil {
			return fmt.Errorf("account %q: %w", cmd.Username, err)
		}
		fmt.Fprintf(out, "Password of account %q reset: it no longer works and its sessions are ended.\nTo choose a new password, open within %s:\n", acc.Username, linkValidity)
		printLink(out, token, port, hostnames)
	case RemoveSecondFactor:
		acc, had, err := db.RemoveSecondFactorForAccount(database, cmd.Username)
		if err != nil {
			return fmt.Errorf("account %q: %w", cmd.Username, err)
		}
		if !had {
			fmt.Fprintf(out, "%s has no second factor.\n", acc.Username)
			return nil
		}
		fmt.Fprintf(out, "Second factor removed for %q. All its sessions have ended.\n", acc.Username)
		fmt.Fprintf(out, "%s signs in with the password alone, and can turn it on again in Settings.\n", acc.Username)
	default:
		return ErrUsage
	}
	return nil
}

// localSuffixes end the names that sit on a private network, reached without
// HTTPS (doc/server.md, Host names).
var localSuffixes = []string{".local", ".lan", ".internal", ".home.arpa"}

// isLocalName reports whether name is reached without HTTPS: an IP address,
// a name with no dot, or one ending with one of localSuffixes.
func isLocalName(name string) bool {
	if _, err := netip.ParseAddr(name); err == nil {
		return true
	}
	name = strings.ToLower(name)
	if !strings.Contains(name, ".") {
		return true
	}
	for _, suffix := range localSuffixes {
		if strings.HasSuffix(name, suffix) {
			return true
		}
	}
	return false
}

// printLink prints the set-password link with the first listed name, or the
// path with an example to adapt when no name is listed.
func printLink(out io.Writer, token string, port int, hostnames []string) {
	if len(hostnames) == 0 {
		fmt.Fprintf(out, "  <your address>/set-password#%s\n  (e.g. http://localhost:%d/set-password#%s)\n", token, port, token)
		return
	}
	name := hostnames[0]
	if isLocalName(name) {
		if addr, err := netip.ParseAddr(name); err == nil && addr.Is6() {
			name = "[" + name + "]"
		}
		fmt.Fprintf(out, "  http://%s:%d/set-password#%s\n", name, port, token)
		return
	}
	fmt.Fprintf(out, "  https://%s/set-password#%s\n", name, token)
}
