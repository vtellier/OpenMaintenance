package tests

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
)

const (
	lookupRoute      = "/api/set-password/lookup"
	setPasswordRoute = "/api/set-password"
)

// linkCall sends a token to a set-password route from a client address. The
// password is a good one: only the token decides.
func linkCall(e *echo.Echo, route, addr, token string) *httptest.ResponseRecorder {
	return post(e, http.MethodPost, route, addr, `{"token":"`+token+`","password":"a long enough password"}`)
}

func linkAttempt(e *echo.Echo, route, addr, token string) int {
	return linkCall(e, route, addr, token).Code
}

// Issue #229: a lookup or a use with a token that is not valid counts as a
// failure on a link counter for the client IP, with the waits of the guessing
// protection; while that IP waits, the link routes answer 429.
func TestSetPasswordLinks_InvalidTokensMakeTheIPWait(t *testing.T) {
	const ip = "203.0.113.7:4000"
	invalid := strings.Repeat("A", 43)
	tests := []struct {
		name  string
		route string // the route that counts the failures
		wait  string // the route that is then refused
	}{
		{"lookups, then a lookup", lookupRoute, lookupRoute},
		{"uses, then a use", setPasswordRoute, setPasswordRoute},
		{"lookups, then a use", lookupRoute, setPasswordRoute},
		{"uses, then a lookup", setPasswordRoute, lookupRoute},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			e, h, _ := newTestServer(t)
			freezeClock(h)
			h.AllowInsecureSignIn = true // the address is public; plain HTTP is not what is tested
			token := newAccountWithLink(t, h, "alice", h.Now())

			for i := 1; i <= 5; i++ { // the first failures cost nothing
				if code := linkAttempt(e, tt.route, ip, invalid); code != http.StatusNotFound {
					t.Fatalf("invalid token %d: got %d, want 404", i, code)
				}
			}
			// Waiting: refused even with a valid token, before it is looked up.
			rec := linkCall(e, tt.wait, ip, token)
			expectWaiting(t, rec, "60")
		})
	}
}

// Issue #229: the link counter is the client IP's alone, apart from sign-in's.
func TestSetPasswordLinks_CounterIsApartFromSignIn(t *testing.T) {
	const ip = "203.0.113.7:4000"
	const other = "203.0.113.8:4000"
	invalid := strings.Repeat("A", 43)

	t.Run("reloading an expired link never makes sign-in wait", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		freezeClock(h)
		h.AllowInsecureSignIn = true
		seedAccount(t, h, "alice", goodPassword, true)
		for i := 0; i < 6; i++ {
			linkAttempt(e, lookupRoute, ip, invalid)
		}
		if rec := attempt(e, ip, "alice", goodPassword); rec.Code != http.StatusNoContent {
			t.Errorf("sign-in from the IP that waits on links: got %d (%s), want 204", rec.Code, rec.Body.String())
		}
	})
	t.Run("failed sign-ins never make the link routes wait", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		freezeClock(h)
		h.AllowInsecureSignIn = true
		seedAccount(t, h, "alice", goodPassword, true)
		token := newAccountWithLink(t, h, "bob", h.Now())
		failTimes(t, e, 5, ip, "alice")
		expectWaiting(t, attempt(e, ip, "alice", goodPassword), "60")
		if code := linkAttempt(e, lookupRoute, ip, token); code != http.StatusOK {
			t.Errorf("lookup from the IP that waits on sign-in: got %d, want 200", code)
		}
	})
	t.Run("another IP is not made to wait", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		freezeClock(h)
		h.AllowInsecureSignIn = true
		token := newAccountWithLink(t, h, "alice", h.Now())
		for i := 0; i < 5; i++ {
			linkAttempt(e, lookupRoute, ip, invalid)
		}
		expectWaiting(t, linkCall(e, lookupRoute, ip, token), "60")
		if code := linkAttempt(e, lookupRoute, other, token); code != http.StatusOK {
			t.Errorf("lookup from another IP: got %d, want 200", code)
		}
	})
}

// Issue #229: a valid link is not a failure, and the wait ends.
func TestSetPasswordLinks_ValidTokensAreNotCountedAndTheWaitEnds(t *testing.T) {
	const ip = "203.0.113.7:4000"
	invalid := strings.Repeat("A", 43)

	t.Run("lookups of a valid link never make the IP wait", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		freezeClock(h)
		token := newAccountWithLink(t, h, "alice", h.Now())
		for i := 1; i <= 10; i++ {
			if code := linkAttempt(e, lookupRoute, ip, token); code != http.StatusOK {
				t.Fatalf("lookup %d: got %d, want 200", i, code)
			}
		}
	})
	t.Run("a valid link does not take back the failures before it", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		freezeClock(h)
		token := newAccountWithLink(t, h, "alice", h.Now())
		for i := 0; i < 4; i++ {
			linkAttempt(e, lookupRoute, ip, invalid)
		}
		linkAttempt(e, lookupRoute, ip, token) // valid: counts nothing
		linkAttempt(e, lookupRoute, ip, invalid)
		expectWaiting(t, linkCall(e, lookupRoute, ip, token), "60")
	})
	t.Run("after the wait the link routes answer again", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		clock := time.Now()
		h.Now = func() time.Time { return clock }
		token := newAccountWithLink(t, h, "alice", clock)
		for i := 0; i < 5; i++ {
			linkAttempt(e, lookupRoute, ip, invalid)
		}
		expectWaiting(t, linkCall(e, lookupRoute, ip, token), "60")
		clock = clock.Add(time.Minute)
		if code := linkAttempt(e, lookupRoute, ip, token); code != http.StatusOK {
			t.Errorf("after the wait: got %d, want 200", code)
		}
	})
	t.Run("a use with a valid link and a password that breaks a rule is not a failure", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		freezeClock(h)
		h.AllowInsecureSignIn = true
		token := newAccountWithLink(t, h, "alice", h.Now())
		for i := 1; i <= 8; i++ {
			rec := post(e, http.MethodPost, setPasswordRoute, ip, `{"token":"`+token+`","password":"short"}`)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("use %d: got %d (%s), want 400", i, rec.Code, rec.Body.String())
			}
		}
	})
}
