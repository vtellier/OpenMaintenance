package main

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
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

// startServer runs the binary with the given server keys and returns its
// origin once it answers. The process is stopped when the test ends.
//
// A free port is found by listening and closing, so another process can take
// it before the server does. The server then exits at once: the attempt is
// repeated with a new port, and an answer from a server that has exited is
// not taken for ours.
func startServer(t *testing.T, bin, dir, serverKeys string) string {
	t.Helper()
	origin, _ := startServerOn(t, bin, dir, "127.0.0.1", serverKeys)
	return origin
}

// lockedBuffer is a Buffer that the process's output and the test can use at
// the same time.
type lockedBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *lockedBuffer) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

// startServerOn is startServer with the server.host to listen on ("" is every
// interface). It also returns what the server logs on stderr, so far.
func startServerOn(t *testing.T, bin, dir, host, serverKeys string) (string, func() string) {
	t.Helper()
	const attempts = 5
	for attempt := 1; attempt <= attempts; attempt++ {
		l, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		port := l.Addr().(*net.TCPAddr).Port
		l.Close()
		writeServerConfig(t, dir, host, port, serverKeys)
		cmd := exec.Command(bin)
		logs := &lockedBuffer{}
		cmd.Stderr = logs
		if err := cmd.Start(); err != nil {
			t.Fatal(err)
		}
		exited := make(chan struct{})
		go func() { cmd.Wait(); close(exited) }()
		t.Cleanup(func() { cmd.Process.Kill(); <-exited })

		origin := fmt.Sprintf("http://127.0.0.1:%d", port)
		for deadline := time.Now().Add(20 * time.Second); time.Now().Before(deadline); {
			select {
			case <-exited:
			default:
				if resp, err := http.Get(origin + "/api/version"); err == nil {
					resp.Body.Close()
					select {
					case <-exited: // the answer was another process's
					default:
						return origin, logs.String
					}
				}
				select {
				case <-exited:
				case <-time.After(50 * time.Millisecond):
					continue
				}
			}
			break // the server exited: most likely the port was taken
		}
		cmd.Process.Kill()
		<-exited
		t.Logf("attempt %d: the server did not start on %s, trying another port", attempt, origin)
	}
	t.Fatalf("the server did not start after %d attempts", attempts)
	return "", nil
}

func getWithHost(t *testing.T, origin, path, host string) (int, string) {
	t.Helper()
	req, err := http.NewRequest(http.MethodGet, origin+path, nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Host = host
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var body bytes.Buffer
	body.ReadFrom(resp.Body)
	return resp.StatusCode, body.String()
}

// Issue #227: the server answers only to IP addresses, localhost and the
// names in server.hostnames, on the API and on the web UI's files alike.
func TestBinary_HostCheck(t *testing.T) {
	bin, dir := buildBinary(t)
	origin := startServer(t, bin, dir, "  hostnames: [boat.local]\n")

	for _, path := range []string{"/", "/index.html", "/equipments", "/api/version"} {
		for _, host := range []string{"127.0.0.1:3001", "localhost", "boat.local", "BOAT.local:3001"} {
			if code, _ := getWithHost(t, origin, path, host); code == http.StatusMisdirectedRequest {
				t.Errorf("GET %s with Host %q: 421, want it served", path, host)
			}
		}
		code, body := getWithHost(t, origin, path, "evil.example.com")
		if code != http.StatusMisdirectedRequest || !strings.Contains(body, `does not answer to the name "evil.example.com"`) {
			t.Errorf("GET %s with Host evil.example.com: %d %q, want 421 and the explanation", path, code, body)
		}
	}
}

func TestBinary_CheckHostFalseServesEveryName(t *testing.T) {
	bin, dir := buildBinary(t)
	origin := startServer(t, bin, dir, "  check_host: false\n")

	for _, path := range []string{"/", "/api/version"} {
		if code, _ := getWithHost(t, origin, path, "evil.example.com"); code != http.StatusOK {
			t.Errorf("GET %s with Host evil.example.com: %d, want 200", path, code)
		}
	}
}

// refusedPort is the port of a server that never starts: it is never bound
// when the server refuses.
const refusedPort = 3999

// writeServerConfig writes the config.yaml of a server listening on host:port.
func writeServerConfig(t *testing.T, dir, host string, port int, serverKeys string) {
	t.Helper()
	cfg := fmt.Sprintf("server:\n  host: %q\n  port: %d\n%s", host, port, serverKeys)
	if err := os.WriteFile(filepath.Join(dir, "config.yaml"), []byte(cfg), 0644); err != nil {
		t.Fatal(err)
	}
}

// Issue #228: with no account and an address that is not loopback, the server
// refuses to start, before it takes a backup or migrates anything.
func TestBinary_RefusesToStartWithoutAccountWhenReachable(t *testing.T) {
	wantMessage := "OpenMaintenance has no account, and it listens on every interface: anyone who reaches it could read and change all the data.\n" +
		"Choose one:\n" +
		"  1. create an account:  openmaintenance account add <username> --admin\n" +
		"  2. listen on this machine only:  server.host: 127.0.0.1 in config.yaml\n" +
		"  3. stay open on purpose:  server.allow_open_access: true in config.yaml\n"

	// A database at schema 10, before accounts: starting would back it up and
	// migrate it.
	oldDatabase := func(t *testing.T, dir string) {
		database, err := sql.Open("sqlite3", filepath.Join(dir, "maintenance.db"))
		if err != nil {
			t.Fatal(err)
		}
		defer database.Close()
		for _, stmt := range []string{
			`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
			`INSERT INTO meta (key, value) VALUES ('schema_version', '10')`,
		} {
			if _, err := database.Exec(stmt); err != nil {
				t.Fatal(err)
			}
		}
	}

	tests := []struct {
		name  string
		setup func(t *testing.T, dir string)
		host  string
	}{
		{"no database, every interface (empty)", func(t *testing.T, dir string) {}, ""},
		{"no database, 0.0.0.0", func(t *testing.T, dir string) {}, "0.0.0.0"},
		{"database from before accounts, every interface", oldDatabase, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			bin, dir := buildBinary(t)
			tt.setup(t, dir)
			writeServerConfig(t, dir, tt.host, refusedPort, "")
			dbPath := filepath.Join(dir, "maintenance.db")
			before, dbBefore := dirListing(t, dir), readIfExists(dbPath)

			stdout, stderr, code := run(t, bin)
			if code != 1 {
				t.Errorf("exit status %d, want 1\nstdout: %s\nstderr: %s", code, stdout, stderr)
			}
			if !strings.Contains(stderr, wantMessage) {
				t.Errorf("stderr:\n%s\nwant it to contain:\n%s", stderr, wantMessage)
			}
			if exists(filepath.Join(dir, "backups")) {
				t.Errorf("a backup was taken before the refusal")
			}
			if after := dirListing(t, dir); after != before {
				t.Errorf("files changed by the refusal:\n%s\nwas:\n%s", after, before)
			}
			if !bytes.Equal(readIfExists(dbPath), dbBefore) {
				t.Errorf("the database was changed by the refusal")
			}
		})
	}
}

func dirListing(t *testing.T, dir string) string {
	t.Helper()
	var names []string
	filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err == nil && filepath.Base(path) != "openmaintenance" && filepath.Base(path) != "config.yaml" {
			names = append(names, path)
		}
		return nil
	})
	return strings.Join(names, "\n")
}

func readIfExists(path string) []byte {
	b, _ := os.ReadFile(path)
	return b
}

// Issue #228: the refusal names the address when it is a single one.
func TestBinary_RefusalNamesASingleAddress(t *testing.T) {
	bin, dir := buildBinary(t)
	writeServerConfig(t, dir, "192.168.1.20", refusedPort, "")

	_, stderr, code := run(t, bin)
	if code != 1 || !strings.Contains(stderr, "it listens on 192.168.1.20: anyone who reaches it") {
		t.Errorf("exit %d, stderr:\n%s", code, stderr)
	}
}

// Issue #228: an account is enough to start on every interface, without a
// warning.
func TestBinary_StartsWithAnAccountOnEveryInterface(t *testing.T) {
	bin, dir := buildBinary(t)
	if _, stderr, code := run(t, bin, "account", "add", "alice"); code != 0 {
		t.Fatalf("account add: exit %d: %s", code, stderr)
	}

	_, logs := startServerOn(t, bin, dir, "", "")
	if strings.Contains(logs(), "allow_open_access") {
		t.Errorf("a warning was logged although an account exists:\n%s", logs())
	}
}

// Issue #228: on loopback, no account is fine: nothing else can reach it.
func TestBinary_StartsOnLoopbackWithoutAccount(t *testing.T) {
	bin, dir := buildBinary(t)

	_, logs := startServerOn(t, bin, dir, "127.0.0.1", "")
	if strings.Contains(logs(), "allow_open_access") {
		t.Errorf("a warning was logged on loopback:\n%s", logs())
	}
}

// Issue #228: with server.allow_open_access, the server starts without an
// account and warns on every start.
func TestBinary_OpenAccessOptInStartsAndWarnsOnEveryStart(t *testing.T) {
	bin, dir := buildBinary(t)

	// Each start is a subtest, so the first server is stopped (its cleanup runs
	// when the subtest ends) before the second one opens the same database.
	for _, start := range []string{"first start", "second start"} {
		t.Run(start, func(t *testing.T) {
			origin, logs := startServerOn(t, bin, dir, "", "  allow_open_access: true\n")
			want := "warning: no account and server.allow_open_access is on: anyone who reaches port "
			if got := logs(); !strings.Contains(got, want) || !strings.Contains(got, " on every interface can use this OpenMaintenance") {
				t.Errorf("%s (%s): log:\n%s\nwant the open-access warning", start, origin, got)
			}
		})
	}
}

// Issue #228: the refusal rule is for the server only: the account commands
// still work with no account on every interface.
func TestBinary_AccountCommandsWorkWithoutAccountOnEveryInterface(t *testing.T) {
	bin, dir := buildBinary(t)
	writeServerConfig(t, dir, "", refusedPort, "")

	stdout, stderr, code := run(t, bin, "account", "add", "alice", "--admin")
	if code != 0 {
		t.Fatalf("account add: exit %d\nstdout: %s\nstderr: %s", code, stdout, stderr)
	}
	if !strings.HasPrefix(stdout, "Account \"alice\" created (admin).\n") {
		t.Errorf("account add printed:\n%s", stdout)
	}
}
