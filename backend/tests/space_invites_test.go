package tests

import (
	"net/http"
	"testing"
	"time"
)

// spaceInvite creates an invite into the space as the account of the cookie.
func spaceInvite(t *testing.T, w spaceWorld, who *http.Cookie, slug string) createdInvite {
	t.Helper()
	return decode[createdInvite](t, do(w.e, http.MethodPost, "/api/spaces/"+slug+"/invites", nil, who), http.StatusCreated)
}

func spaceInvites(t *testing.T, w spaceWorld, who *http.Cookie, slug string) []inviteRow {
	t.Helper()
	return decode[[]inviteRow](t, do(w.e, http.MethodGet, "/api/spaces/"+slug+"/invites", nil, who), http.StatusOK)
}

// Issue #233: an owner invites into the space: 201 with an id, a token valid
// for 7 days of which only a hash is stored, and the invite is into that space.
func TestCreateSpaceInvite_OwnerGetsATokenIntoTheSpace(t *testing.T) {
	w := newSpaceWorld(t)
	freezeClock(w.h)

	inv := spaceInvite(t, w, w.bob, "our-boat")

	if want := w.h.Now().UTC().Truncate(time.Second).Add(7 * 24 * time.Hour); !inv.ExpiresAt.Equal(want) {
		t.Errorf("expires_at = %v, want %v", inv.ExpiresAt, want)
	}
	var slug, stored string
	if err := w.h.DB.QueryRow(`SELECT s.slug, i.token_hash FROM invites i JOIN spaces s ON s.id = i.space_id WHERE i.id = ?`, inv.ID).Scan(&slug, &stored); err != nil {
		t.Fatalf("the invite is not into a space: %v", err)
	}
	if slug != "our-boat" || stored == "" || stored == inv.Token {
		t.Errorf("invite into %q with stored token %q, want our-boat and a hash", slug, stored)
	}
}

// Issue #233: owners list the pending invites into their space, with their
// creator; the admin's list does not show them, and theirs is not the admin's.
func TestListSpaceInvites_OwnersSeeTheSpacesPendingInvites(t *testing.T) {
	w := newSpaceWorld(t)
	freezeClock(w.h)
	mine := spaceInvite(t, w, w.bob, "our-boat")
	spaceInvite(t, w, w.alice, "my-space") // another space's
	adminInv := newInvite(t, w.e, w.alice) // into no space

	got := spaceInvites(t, w, w.bob, "our-boat")

	if len(got) != 1 || got[0].ID != mine.ID || got[0].CreatedBy == nil || *got[0].CreatedBy != "bob" || !got[0].ExpiresAt.Equal(mine.ExpiresAt) {
		t.Errorf("got %+v, want only invite %d created by bob", got, mine.ID)
	}
	admins := pendingInvites(t, w.e, w.alice)
	if len(admins) != 1 || admins[0].ID != adminInv.ID {
		t.Errorf("GET /api/invites = %+v, want only the admin's invite %d", admins, adminInv.ID)
	}
}

// Issue #233: the space's invite routes are for owners: 404 for anyone outside
// the space (the admin included), 403 "owners only" for a member who is not an
// owner, 401 on an open instance and without a session.
func TestSpaceInviteRoutes_OwnersOnly(t *testing.T) {
	w := newSpaceWorld(t)
	w.addMember(t, "our-boat", "carol", "member")
	routes := []struct{ method, path string }{
		{http.MethodGet, "/api/spaces/our-boat/invites"},
		{http.MethodPost, "/api/spaces/our-boat/invites"},
	}
	for _, r := range routes {
		t.Run(r.method, func(t *testing.T) {
			if rec := do(w.e, r.method, r.path, nil, w.carol); rec.Code != http.StatusForbidden || errorOf(t, rec) != "owners only" {
				t.Errorf("member: got %d %s, want 403 owners only", rec.Code, rec.Body.String())
			}
			if rec := do(w.e, r.method, r.path, nil, w.alice); rec.Code != http.StatusNotFound || errorOf(t, rec) != "Space not found" {
				t.Errorf("admin outside the space: got %d %s, want 404 Space not found", rec.Code, rec.Body.String())
			}
			if rec := do(w.e, r.method, r.path, nil); rec.Code != http.StatusUnauthorized {
				t.Errorf("no session: got %d, want 401", rec.Code)
			}
		})
	}
	if n := countOf(t, w.h, `SELECT COUNT(*) FROM invites`); n != 0 {
		t.Errorf("%d invites stored by refused requests, want none", n)
	}
}

// Issue #233: an open instance has no account to invite from: 401.
func TestSpaceInviteRoutes_OpenInstanceIs401(t *testing.T) {
	e, _, _ := newTestServer(t)
	for _, method := range []string{http.MethodGet, http.MethodPost} {
		if rec := do(e, method, "/api/spaces/my-space/invites", nil); rec.Code != http.StatusUnauthorized {
			t.Errorf("%s: got %d (%s), want 401", method, rec.Code, rec.Body.String())
		}
	}
}
