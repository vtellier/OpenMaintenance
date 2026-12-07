package main

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// buildBinary builds the server into a fresh directory, so that its
// config.yaml, database and backups are the test's own.
func buildBinary(t *testing.T) (bin, dir string) {
	t.Helper()
	dir = t.TempDir()
	bin = filepath.Join(dir, "openmaintenance")
	if out, err := exec.Command("go", "build", "-o", bin, ".").CombinedOutput(); err != nil {
		t.Fatalf("go build: %v\n%s", err, out)
	}
	return bin, dir
}

func run(t *testing.T, bin string, args ...string) (stdout, stderr string, code int) {
	t.Helper()
	// A server that wrongly starts must fail the test, not hang it.
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, bin, args...)
	var o, e bytes.Buffer
	cmd.Stdout, cmd.Stderr = &o, &e
	err := cmd.Run()
	var exit *exec.ExitError
	switch {
	case ctx.Err() != nil:
		t.Fatalf("run %v: still running after 30s (did it start the server?)", args)
	case err == nil:
	case errors.As(err, &exit):
		code = exit.ExitCode()
	default:
		t.Fatalf("run %v: %v", args, err)
	}
	return o.String(), e.String(), code
}

func exists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

// Issue #45: any argument that is not a command prints the usage and exits
// with status 2, without opening the database (and so without a backup).
func TestBinary_UnknownArgumentPrintsUsageAndExits2(t *testing.T) {
	bin, dir := buildBinary(t)

	for _, args := range [][]string{{"--version"}, {"acount", "add", "alice"}, {"account", "add"}} {
		_, stderr, code := run(t, bin, args...)
		if code != 2 {
			t.Errorf("%v: exit status %d, want 2", args, code)
		}
		if !strings.Contains(stderr, "openmaintenance account add <username> [--admin]") {
			t.Errorf("%v: usage not printed on stderr:\n%s", args, stderr)
		}
	}
	if exists(filepath.Join(dir, "maintenance.db")) || exists(filepath.Join(dir, "backups")) {
		t.Errorf("the usage path opened the database or took a backup")
	}
}

// Issue #45: the account commands create the database when it does not
// exist, print the set-password link, and report errors with exit status 1.
func TestBinary_AccountCommands(t *testing.T) {
	bin, dir := buildBinary(t)

	stdout, stderr, code := run(t, bin, "account", "add", "Alice")
	if code != 0 {
		t.Fatalf("account add: exit %d\nstdout: %s\nstderr: %s", code, stdout, stderr)
	}
	if !strings.HasPrefix(stdout, "Account \"alice\" created (admin).\n") || !strings.Contains(stdout, "/set-password#") {
		t.Errorf("account add printed:\n%s", stdout)
	}
	if !exists(filepath.Join(dir, "maintenance.db")) {
		t.Errorf("the database was not created")
	}
	if exists(filepath.Join(dir, "backups")) {
		t.Errorf("a backup was taken although nothing migrated")
	}

	if _, stderr, code := run(t, bin, "account", "add", "alice"); code != 1 || !strings.Contains(stderr, "already taken") {
		t.Errorf("duplicate: exit %d, stderr %q; want 1 and 'already taken'", code, stderr)
	}
	if _, stderr, code := run(t, bin, "account", "reset-password", "nobody"); code != 1 || !strings.Contains(stderr, "no such account") {
		t.Errorf("unknown: exit %d, stderr %q; want 1 and 'no such account'", code, stderr)
	}

	stdout, _, code = run(t, bin, "account", "reset-password", "alice")
	if code != 0 || !strings.HasPrefix(stdout, "Password of account \"alice\" reset") {
		t.Errorf("reset-password: exit %d, stdout:\n%s", code, stdout)
	}
	if exists(filepath.Join(dir, "backups")) {
		t.Errorf("a backup was taken although nothing migrated")
	}
}
