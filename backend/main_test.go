package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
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

// startServer runs the binary with the given server keys and returns its
// origin once it answers. The process is stopped when the test ends.
//
// A free port is found by listening and closing, so another process can take
// it before the server does. The server then exits at once: the attempt is
// repeated with a new port, and an answer from a server that has exited is
// not taken for ours.
func startServer(t *testing.T, bin, dir, serverKeys string) string {
	t.Helper()
	const attempts = 5
	for attempt := 1; attempt <= attempts; attempt++ {
		l, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		port := l.Addr().(*net.TCPAddr).Port
		l.Close()
		cfg := fmt.Sprintf("server:\n  host: 127.0.0.1\n  port: %d\n%s", port, serverKeys)
		if err := os.WriteFile(filepath.Join(dir, "config.yaml"), []byte(cfg), 0644); err != nil {
			t.Fatal(err)
		}
		cmd := exec.Command(bin)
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
						return origin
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
	return ""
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
