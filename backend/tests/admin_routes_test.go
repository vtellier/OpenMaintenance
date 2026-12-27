package tests

import (
	"net/http"
	"testing"

	"github.com/vtellier/OpenMaintenance/internal/updater"
)

var instanceRoutes = []struct{ method, path string }{
	{http.MethodGet, "/api/backups"},
	{http.MethodGet, "/api/update-status"},
	{http.MethodPost, "/api/update-status/check"},
}

// Issue #226: the instance routes answer 403 "admin only" to an account that
// is not an admin, 200 to an admin, and as before on an open instance.
func TestInstanceRoutes_AdminOnly(t *testing.T) {
	e, h, _ := newTestServer(t)
	github := &fakeGitHub{respond: githubRelease("v0.0.1")}
	h.Updates = updater.NewChecker("test", &http.Client{Transport: github})

	// Open instance: nobody signs in, everything answers as before.
	for _, r := range instanceRoutes {
		t.Run("open instance "+r.method+" "+r.path, func(t *testing.T) {
			if rec := do(e, r.method, r.path, nil); rec.Code != http.StatusOK {
				t.Errorf("got %d (%s), want 200", rec.Code, rec.Body.String())
			}
		})
	}

	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, false)
	admin := signIn(t, e, "alice", goodPassword)
	member := signIn(t, e, "bob", goodPassword)

	for _, r := range instanceRoutes {
		t.Run("admin "+r.method+" "+r.path, func(t *testing.T) {
			if rec := do(e, r.method, r.path, nil, admin); rec.Code != http.StatusOK {
				t.Errorf("got %d (%s), want 200", rec.Code, rec.Body.String())
			}
		})
		t.Run("not an admin "+r.method+" "+r.path, func(t *testing.T) {
			rec := do(e, r.method, r.path, nil, member)
			if rec.Code != http.StatusForbidden || errorOf(t, rec) != "admin only" {
				t.Errorf("got %d %s, want 403 admin only", rec.Code, rec.Body.String())
			}
		})
		t.Run("no session "+r.method+" "+r.path, func(t *testing.T) {
			if rec := do(e, r.method, r.path, nil); rec.Code != http.StatusUnauthorized {
				t.Errorf("got %d (%s), want 401", rec.Code, rec.Body.String())
			}
		})
	}

	// A refused request does not reach GitHub: only the open-instance and
	// admin POSTs did, and the second was answered from the cache.
	if got := github.requests.Load(); got != 1 {
		t.Errorf("GitHub was queried %d times, want 1", got)
	}
}

// Issue #226: the admin flag is read on every request, so a change takes
// effect on the account's next request.
func TestInstanceRoutes_AdminFlagTakesEffectOnTheNextRequest(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	bob := seedAccount(t, h, "bob", goodPassword, false)
	c := signIn(t, e, "bob", goodPassword)

	if rec := do(e, http.MethodGet, "/api/backups", nil, c); rec.Code != http.StatusForbidden {
		t.Fatalf("before: got %d (%s), want 403", rec.Code, rec.Body.String())
	}
	if _, err := h.DB.Exec(`UPDATE accounts SET admin = 1 WHERE id = ?`, bob.ID); err != nil {
		t.Fatal(err)
	}
	if rec := do(e, http.MethodGet, "/api/backups", nil, c); rec.Code != http.StatusOK {
		t.Errorf("after being made admin: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
}

// Issue #226: GET /api/session says whether the account is an admin.
func TestSession_CarriesAdmin(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, false)
	// The second factor's fields came with #236 (both accounts have it off), mcp_enabled with #371, language/region with #390.
	for _, tc := range []struct{ user, want string }{
		{"alice", `{"account":{"admin":true,"language":null,"mcp_enabled":true,"recovery_codes_left":null,"region":null,"second_factor":false,"username":"alice"},"open":false}`},
		{"bob", `{"account":{"admin":false,"language":null,"mcp_enabled":true,"recovery_codes_left":null,"region":null,"second_factor":false,"username":"bob"},"open":false}`},
	} {
		t.Run(tc.user, func(t *testing.T) {
			rec := do(e, http.MethodGet, "/api/session", nil, signIn(t, e, tc.user, goodPassword))
			if got := rec.Body.String(); rec.Code != http.StatusOK || got != tc.want+"\n" {
				t.Errorf("got %d %s, want 200 %s", rec.Code, got, tc.want)
			}
		})
	}
}
