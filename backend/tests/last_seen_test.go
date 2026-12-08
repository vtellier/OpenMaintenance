package tests

import (
	"database/sql"
	"net/http"
	"testing"
	"time"
)

// lastSeenOf reads accounts.last_seen_at of a username; ok is false while it
// is empty.
func lastSeenOf(t *testing.T, db *sql.DB, username string) (time.Time, bool) {
	t.Helper()
	var seen sql.NullTime
	if err := db.QueryRow(`SELECT last_seen_at FROM accounts WHERE username = ?`, username).Scan(&seen); err != nil {
		t.Fatalf("read last_seen_at: %v", err)
	}
	return seen.Time, seen.Valid
}

// Issue #226: last seen is empty until the first sign-in, then follows each
// sign-in and each renewal of a session (at most once a day), and survives
// sign-out.
func TestLastSeen_FollowsSignInAndSessionRenewal(t *testing.T) {
	e, h, _ := newTestServer(t)
	clock := time.Now().UTC().Truncate(time.Second)
	h.Now = func() time.Time { return clock }
	seedAccount(t, h, "alice", goodPassword, true)

	if _, ok := lastSeenOf(t, h.DB, "alice"); ok {
		t.Fatalf("last_seen_at is set before any sign-in")
	}

	start := clock
	c := signIn(t, e, "alice", goodPassword)
	if got, ok := lastSeenOf(t, h.DB, "alice"); !ok || !got.Equal(start) {
		t.Errorf("after sign-in: last_seen_at = %v (set=%v), want %v", got, ok, start)
	}

	// Within a day, using the session writes nothing.
	clock = clock.Add(23 * time.Hour)
	do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, c)
	if got, _ := lastSeenOf(t, h.DB, "alice"); !got.Equal(start) {
		t.Errorf("within a day: last_seen_at = %v, want %v unchanged", got, start)
	}

	// A day after the last use, the renewal records it.
	clock = clock.Add(2 * time.Hour)
	do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, c)
	if got, _ := lastSeenOf(t, h.DB, "alice"); !got.Equal(clock) {
		t.Errorf("after a renewal: last_seen_at = %v, want %v", got, clock)
	}

	// Kept when the session ends.
	renewedAt := clock
	clock = clock.Add(time.Hour)
	if rec := do(e, http.MethodDelete, "/api/session", nil, c); rec.Code != http.StatusNoContent {
		t.Fatalf("sign out: %d (%s)", rec.Code, rec.Body.String())
	}
	if got, ok := lastSeenOf(t, h.DB, "alice"); !ok || !got.Equal(renewedAt) {
		t.Errorf("after sign-out: last_seen_at = %v (set=%v), want %v kept", got, ok, renewedAt)
	}
}

// Issue #226: using a set-password link signs the browser in, which counts.
func TestLastSeen_SetPasswordLinkSignsIn(t *testing.T) {
	e, h, _ := newTestServer(t)
	clock := time.Now().UTC().Truncate(time.Second)
	h.Now = func() time.Time { return clock }
	token := newAccountWithLink(t, h, "alice", clock)

	rec := do(e, http.MethodPost, "/api/set-password", map[string]string{"token": token, "password": "my first passphrase"})
	if rec.Code != http.StatusNoContent {
		t.Fatalf("set password: %d (%s)", rec.Code, rec.Body.String())
	}
	if got, ok := lastSeenOf(t, h.DB, "alice"); !ok || !got.Equal(clock) {
		t.Errorf("last_seen_at = %v (set=%v), want %v", got, ok, clock)
	}
}
