package hostcheck

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/spa"
)

// newServer is an Echo with the check in front of an API route and the web
// UI's catch-all, as main wires them.
func newServer(t *testing.T, names []string) *echo.Echo {
	t.Helper()
	checker, err := New(names)
	if err != nil {
		t.Fatalf("New(%v): %v", names, err)
	}
	e := echo.New()
	e.Use(checker.Middleware())
	e.GET("/api/version", func(c echo.Context) error { return c.String(http.StatusOK, "api") })
	spa.Register(e, fstest.MapFS{"index.html": {Data: []byte("web ui")}}, "/api")
	return e
}

func get(e *echo.Echo, path, host string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, path, nil)
	req.Host = host
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

// Issue #227: serves IP addresses localhost and listed names.
func TestChecker_ServesIPAddressesLocalhostAndListedNames(t *testing.T) {
	e := newServer(t, []string{"boat.local", "Maintenance.Example.com"})

	for _, host := range []string{
		"127.0.0.1", "127.0.0.1:3001", "192.168.1.20:3001", "10.0.0.5",
		"[::1]", "[::1]:3001", "[2001:db8::1]:3001",
		"localhost", "localhost:5173", "LocalHost:3001",
		"boat.local", "boat.local:3001", "BOAT.Local",
		"maintenance.example.com", "MAINTENANCE.EXAMPLE.COM:443",
	} {
		for _, path := range []string{"/api/version", "/", "/equipments", "/api/nothing"} {
			rec := get(e, path, host)
			if rec.Code == http.StatusMisdirectedRequest {
				t.Errorf("GET %s with Host %q: got 421, want it served", path, host)
			}
		}
	}
}

// Issue #227: refuses other names with 421 on every path.
func TestChecker_RefusesOtherNamesWith421OnEveryPath(t *testing.T) {
	e := newServer(t, []string{"boat.local"})

	for _, host := range []string{"evil.example.com", "evil.example.com:3001", "boat.local.evil.com", "", "boat.localx", "localhost.evil.com"} {
		for _, path := range []string{"/api/version", "/", "/index.html", "/equipments", "/api/nothing"} {
			rec := get(e, path, host)
			if rec.Code != http.StatusMisdirectedRequest {
				t.Errorf("GET %s with Host %q: status %d, want 421", path, host, rec.Code)
			}
			if strings.Contains(rec.Body.String(), "web ui") || rec.Body.String() == "api" {
				t.Errorf("GET %s with Host %q: the app answered a refused name", path, host)
			}
		}
	}
}

// Issue #227: the refusal body is plain text naming the host.
func TestChecker_RefusalBodyIsPlainTextNamingTheHost(t *testing.T) {
	e := newServer(t, nil)

	rec := get(e, "/", "Boat.Local:3001")

	want := "This OpenMaintenance does not answer to the name \"boat.local\".\n" +
		"If it should, add it to server.hostnames in config.yaml, then restart.\n"
	if rec.Body.String() != want {
		t.Errorf("body = %q, want %q", rec.Body.String(), want)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/plain") {
		t.Errorf("Content-Type = %q, want text/plain", ct)
	}
	if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}
}

// Issue #227: the refusal body cannot carry markup or control characters.
func TestChecker_RefusalBodyCannotCarryMarkupOrControlCharacters(t *testing.T) {
	e := newServer(t, nil)

	rec := get(e, "/", "<script>alert(1)</script>\r\nx"+strings.Repeat("a", 500))

	body := rec.Body.String()
	if rec.Code != http.StatusMisdirectedRequest {
		t.Fatalf("status %d, want 421", rec.Code)
	}
	if strings.Count(body, "\n") != 2 || strings.ContainsAny(body, "\r<>") {
		t.Errorf("body carries what the Host header sent: %q", body)
	}
	if len(body) > 300 {
		t.Errorf("body is %d bytes, want the name cut short", len(body))
	}
}

// Issue #227: no name listed serves only IP addresses and localhost.
func TestChecker_NoNameListedServesOnlyIPAddressesAndLocalhost(t *testing.T) {
	e := newServer(t, nil)

	if rec := get(e, "/", "127.0.0.1:3001"); rec.Code != http.StatusOK {
		t.Errorf("IP: status %d, want 200", rec.Code)
	}
	if rec := get(e, "/", "boat.local"); rec.Code != http.StatusMisdirectedRequest {
		t.Errorf("name: status %d, want 421", rec.Code)
	}
}

// Issue #227: rejects what is not a host name.
func TestNew_RejectsWhatIsNotAHostName(t *testing.T) {
	for _, bad := range []string{"", "  ", "boat.local:3001", "https://boat.local", "boat.local/path", "two words", "[::1]"} {
		if _, err := New([]string{bad}); err == nil {
			t.Errorf("New([%q]) = nil error, want one", bad)
		}
	}
}

// Issue #227: refusals are logged with the name at most once a minute.
func TestChecker_RefusalsAreLoggedWithTheNameAtMostOnceAMinute(t *testing.T) {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	var lines []string
	checker, err := New(nil)
	if err != nil {
		t.Fatal(err)
	}
	checker.now = func() time.Time { return now }
	checker.logf = func(format string, args ...any) { lines = append(lines, fmt.Sprintf(format, args...)) }
	e := echo.New()
	e.Use(checker.Middleware())
	e.GET("/", func(c echo.Context) error { return c.String(http.StatusOK, "ok") })

	get(e, "/", "boat.local")
	get(e, "/", "other.local")
	now = now.Add(59 * time.Second)
	get(e, "/", "third.local")
	if len(lines) != 1 || !strings.Contains(lines[0], `"boat.local"`) {
		t.Fatalf("after 59s: log lines = %q, want one naming boat.local", lines)
	}

	now = now.Add(time.Second)
	get(e, "/", "fourth.local")
	if len(lines) != 2 || !strings.Contains(lines[1], `"fourth.local"`) {
		t.Fatalf("after 60s: log lines = %q, want a second one naming fourth.local", lines)
	}

	// A served request logs nothing.
	get(e, "/", "127.0.0.1")
	if len(lines) != 2 {
		t.Errorf("a served request logged: %q", lines)
	}
}
