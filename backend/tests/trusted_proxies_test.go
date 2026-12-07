package tests

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/clientip"
)

// attemptVia signs in from a connection address, with an X-Forwarded-For.
func attemptVia(e *echo.Echo, remote, forwardedFor, username string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, "/api/session",
		strings.NewReader(`{"username":"`+username+`","password":"not the password"}`))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	if forwardedFor != "" {
		req.Header.Set("X-Forwarded-For", forwardedFor)
	}
	req.RemoteAddr = remote
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

// failFrom makes n failures from one client, each with another username, so
// that only the IP counter fills up.
func failFrom(t *testing.T, e *echo.Echo, n int, remote, forwardedFor string) {
	t.Helper()
	for i := range n {
		username := "user" + itoa(i) + strings.ReplaceAll(forwardedFor, " ", "")
		if rec := attemptVia(e, remote, forwardedFor, username); rec.Code != http.StatusUnauthorized {
			t.Fatalf("failure %d from %s (X-Forwarded-For %q): got %d (%s), want 401", i+1, remote, forwardedFor, rec.Code, rec.Body.String())
		}
	}
}

// doc/server.md: a client that is not a trusted proxy cannot pick its own IP
// with X-Forwarded-For, so it cannot dodge the slow-down.
func TestTrustedProxies_ClientOutsideTheListCannotDodgeTheSlowDown(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	h.TrustedProxies = clientip.Default()
	h.AllowInsecureSignIn = true // the address is public; plain HTTP is not what is tested

	const remote = "203.0.113.7:4000"
	for i, fake := range []string{"198.51.100.1", "198.51.100.2", "10.0.0.9", "192.0.2.5, 192.0.2.6", "198.51.100.3"} {
		if rec := attemptVia(e, remote, fake, "user"+itoa(i)); rec.Code != http.StatusUnauthorized {
			t.Fatalf("failure %d: got %d (%s), want 401", i+1, rec.Code, rec.Body.String())
		}
	}
	expectWaiting(t, attemptVia(e, remote, "198.51.100.99", "another"), "60")
	expectWaiting(t, attemptVia(e, remote, "", "yet-another"), "60")
	// Another real client is not slowed down.
	if rec := attemptVia(e, "203.0.113.8:4000", "", "another"); rec.Code != http.StatusUnauthorized {
		t.Errorf("another client: got %d (%s), want 401", rec.Code, rec.Body.String())
	}
}

// With no trusted proxy at all, the connection's address counts, even from
// loopback.
func TestTrustedProxies_NoneTrustedIgnoresForwardedFor(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	h.TrustedProxies = clientip.Trusted{}

	for i, fake := range []string{"198.51.100.1", "198.51.100.2", "198.51.100.3", "198.51.100.4", "198.51.100.5"} {
		if rec := attemptVia(e, localClient, fake, "user"+itoa(i)); rec.Code != http.StatusUnauthorized {
			t.Fatalf("failure %d: got %d (%s), want 401", i+1, rec.Code, rec.Body.String())
		}
	}
	expectWaiting(t, attemptVia(e, localClient, "198.51.100.99", "another"), "60")
}

// Behind a trusted proxy, each client counts on its own, and a forged address
// further left in X-Forwarded-For buys nothing.
func TestTrustedProxies_ClientsBehindTheProxyAreCountedApart(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	h.TrustedProxies = clientip.Default()
	h.AllowInsecureSignIn = true

	const proxy = "127.0.0.1:50000"
	failFrom(t, e, 5, proxy, "203.0.113.7")
	expectWaiting(t, attemptVia(e, proxy, "203.0.113.7", "another"), "60")
	expectWaiting(t, attemptVia(e, proxy, "1.2.3.4, 203.0.113.7", "again"), "60")
	// Another client behind the same proxy is not slowed down.
	if rec := attemptVia(e, proxy, "203.0.113.8", "another"); rec.Code != http.StatusUnauthorized {
		t.Errorf("another client behind the proxy: got %d (%s), want 401", rec.Code, rec.Body.String())
	}
}

// The plain-HTTP rule looks at the client behind a trusted proxy, not at the
// proxy.
func TestTrustedProxies_PlainHTTPRuleSeesTheClient(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	h.TrustedProxies = clientip.Default()

	for _, tt := range []struct {
		name         string
		forwardedFor string
		want         int
	}{
		{"the proxy itself, on loopback", "", http.StatusNoContent},
		{"private client", "192.168.1.20", http.StatusNoContent},
		{"public client", "203.0.113.7", http.StatusForbidden},
		{"public client behind a private hop", "192.168.1.20, 203.0.113.7", http.StatusForbidden},
		{"a forged private address left of the client", "203.0.113.7, 192.168.1.20", http.StatusNoContent},
	} {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/api/session", strings.NewReader(signInBody))
			req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
			if tt.forwardedFor != "" {
				req.Header.Set("X-Forwarded-For", tt.forwardedFor)
			}
			req.RemoteAddr = "127.0.0.1:50000"
			rec := httptest.NewRecorder()
			e.ServeHTTP(rec, req)
			if rec.Code != tt.want {
				t.Errorf("X-Forwarded-For %q: got %d (%s), want %d", tt.forwardedFor, rec.Code, rec.Body.String(), tt.want)
			}
		})
	}

	// A public client cannot pass for a private one.
	h.TrustedProxies = clientip.Trusted{}
	req := httptest.NewRequest(http.MethodPost, "/api/session", strings.NewReader(signInBody))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.Header.Set("X-Forwarded-For", "192.168.1.20")
	req.RemoteAddr = "8.8.8.8:50000"
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Errorf("public client with a private X-Forwarded-For: got %d (%s), want 403", rec.Code, rec.Body.String())
	}
}

// signInWithProto signs in from a connection address with an
// X-Forwarded-Proto, over plain HTTP.
func signInWithProto(e *echo.Echo, remote string, proto ...string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, "http://example.org/api/session", strings.NewReader(signInBody))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	for _, p := range proto {
		req.Header.Add("X-Forwarded-Proto", p)
	}
	req.RemoteAddr = remote
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

// doc/server.md, Trusted proxies: X-Forwarded-Proto: https counts from a
// trusted proxy, from anyone else it does not. The cookie is Secure to match.
func TestTrustedProxies_ForwardedProtoMakesTheCookieSecure(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	h.TrustedProxies = clientip.Default()

	for name, tc := range map[string]struct {
		remote string
		proto  []string
		secure bool
	}{
		"https from a trusted proxy":      {"127.0.0.1:50000", []string{"https"}, true},
		"HTTPS in capitals":               {"127.0.0.1:50000", []string{"HTTPS"}, true},
		"http from a trusted proxy":       {"127.0.0.1:50000", []string{"http"}, false},
		"no header from a trusted proxy":  {"127.0.0.1:50000", nil, false},
		"anything else from a proxy":      {"127.0.0.1:50000", []string{"wss"}, false},
		"a list, from a trusted proxy":    {"127.0.0.1:50000", []string{"https, http"}, false},
		"two headers, from a trusted one": {"127.0.0.1:50000", []string{"https", "http"}, false},
		"https from a private client":     {"192.168.1.5:50000", []string{"https"}, false},
		"https from a public client":      {"8.8.8.8:50000", []string{"https"}, false},
	} {
		rec := signInWithProto(e, tc.remote, tc.proto...)
		if tc.remote != "8.8.8.8:50000" && rec.Code != http.StatusNoContent {
			t.Fatalf("%s: sign in: %d (%s)", name, rec.Code, rec.Body.String())
		}
		if tc.remote == "8.8.8.8:50000" {
			if len(rec.Result().Cookies()) != 0 {
				t.Errorf("%s: a cookie was set", name)
			}
			continue
		}
		if got := sessionCookie(t, rec).Secure; got != tc.secure {
			t.Errorf("%s: Secure = %v, want %v", name, got, tc.secure)
		}
	}

	// With no trusted proxy, the header is never believed.
	h.TrustedProxies = clientip.Trusted{}
	if got := sessionCookie(t, signInWithProto(e, "127.0.0.1:50000", "https")).Secure; got {
		t.Error("no trusted proxy: Secure = true, want false")
	}
}

// The plain-HTTP rule (#45) lets a public client through when a trusted proxy
// says the request came over HTTPS, and not otherwise.
func TestTrustedProxies_ForwardedProtoLiftsThePlainHTTPRule(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	h.TrustedProxies = clientip.Default()

	// A public client behind a trusted proxy.
	req := func(proto string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodPost, "/api/session", strings.NewReader(signInBody))
		r.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		r.Header.Set("X-Forwarded-For", "203.0.113.7")
		if proto != "" {
			r.Header.Set("X-Forwarded-Proto", proto)
		}
		r.RemoteAddr = "127.0.0.1:50000"
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, r)
		return rec
	}
	if rec := req("https"); rec.Code != http.StatusNoContent {
		t.Errorf("https from a trusted proxy: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	if rec := req("http"); rec.Code != http.StatusForbidden {
		t.Errorf("http from a trusted proxy: got %d (%s), want 403", rec.Code, rec.Body.String())
	}
	if rec := req(""); rec.Code != http.StatusForbidden {
		t.Errorf("no header from a trusted proxy: got %d (%s), want 403", rec.Code, rec.Body.String())
	}

	// A client that is not a trusted proxy cannot claim HTTPS.
	if rec := signInWithProto(e, "8.8.8.8:50000", "https"); rec.Code != http.StatusForbidden {
		t.Errorf("https from a public client: got %d (%s), want 403", rec.Code, rec.Body.String())
	}
}
