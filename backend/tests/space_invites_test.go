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

// Issue #233: the lookup of an invite into a space gives the space's name; the
// admin's invite still gives {}. Neither is used up.
func TestLookupInvite_NamesTheSpaceOfAnInviteIntoOne(t *testing.T) {
	w := newSpaceWorld(t)
	freezeClock(w.h)
	into := spaceInvite(t, w, w.bob, "our-boat")
	admins := newInvite(t, w.e, w.alice)

	rec := do(w.e, http.MethodPost, inviteLookupRoute, map[string]string{"token": into.Token})
	if rec.Code != http.StatusOK || rec.Body.String() != "{\"space_name\":\"Our boat\"}\n" {
		t.Errorf("into a space: got %d %q, want 200 {\"space_name\":\"Our boat\"}", rec.Code, rec.Body.String())
	}
	rec = do(w.e, http.MethodPost, inviteLookupRoute, map[string]string{"token": admins.Token})
	if rec.Code != http.StatusOK || rec.Body.String() != "{}\n" {
		t.Errorf("the admin's: got %d %q, want 200 {}", rec.Code, rec.Body.String())
	}
	if rec := do(w.e, http.MethodPost, inviteLookupRoute, map[string]string{"token": into.Token}); rec.Code != http.StatusOK {
		t.Errorf("second lookup: got %d, want 200 (a lookup uses nothing up)", rec.Code)
	}
}

// Issue #233: using an invite into a space creates the account (not an admin)
// and makes it a member, never an owner; the invite is used up.
func TestUseInvite_IntoASpaceMakesTheNewAccountAMember(t *testing.T) {
	w := newSpaceWorld(t)
	freezeClock(w.h)
	inv := spaceInvite(t, w, w.bob, "our-boat")

	rec := useInvite(w.e, inv.Token, "dana", "a long enough password")
	if rec.Code != http.StatusNoContent {
		t.Fatalf("got %d (%s), want 204", rec.Code, rec.Body.String())
	}

	got := mySpaces(t, w.e, sessionCookie(t, rec))
	if len(got) != 1 || got[0].Slug != "our-boat" || got[0].roleOr("") != "member" {
		t.Errorf("dana's spaces = %+v, want only our-boat as member", got)
	}
	if rec := useInvite(w.e, inv.Token, "erin", "a long enough password"); rec.Code != http.StatusNotFound {
		t.Errorf("second use: got %d, want 404", rec.Code)
	}
	if n := countOf(t, w.h, `SELECT COUNT(*) FROM accounts WHERE admin = 1`); n != 1 {
		t.Errorf("%d admins, want only alice", n)
	}
}

// Issue #233: an invite works only while its creator is an owner of the space.
// Once the creator is demoted, removed or leaves, it is invalid everywhere and
// leaves the list.
func TestSpaceInvite_StopsWorkingWhenItsCreatorIsNoLongerAnOwner(t *testing.T) {
	changes := map[string]func(w spaceWorld){
		"demoted": func(w spaceWorld) {
			if rec := do(w.e, http.MethodPut, "/api/spaces/our-boat/members/carol", map[string]string{"role": "member"}, w.bob); rec.Code != http.StatusNoContent {
				t.Fatalf("demote: %d %s", rec.Code, rec.Body.String())
			}
		},
		"removed": func(w spaceWorld) {
			if rec := do(w.e, http.MethodDelete, "/api/spaces/our-boat/members/carol", nil, w.bob); rec.Code != http.StatusNoContent {
				t.Fatalf("remove: %d %s", rec.Code, rec.Body.String())
			}
		},
		"leaves": func(w spaceWorld) {
			if rec := do(w.e, http.MethodDelete, "/api/spaces/our-boat/members/carol", nil, w.carol); rec.Code != http.StatusNoContent {
				t.Fatalf("leave: %d %s", rec.Code, rec.Body.String())
			}
		},
		"account removed by the admin": func(w spaceWorld) {
			if rec := do(w.e, http.MethodDelete, "/api/accounts/carol", nil, w.alice); rec.Code != http.StatusNoContent {
				t.Fatalf("remove account: %d %s", rec.Code, rec.Body.String())
			}
		},
	}
	for name, change := range changes {
		t.Run(name, func(t *testing.T) {
			w := newSpaceWorld(t)
			freezeClock(w.h)
			w.addMember(t, "our-boat", "carol", "owner")
			stays := spaceInvite(t, w, w.bob, "our-boat")
			inv := spaceInvite(t, w, w.carol, "our-boat")

			change(w)

			if rec := do(w.e, http.MethodPost, inviteLookupRoute, map[string]string{"token": inv.Token}); rec.Code != http.StatusNotFound {
				t.Errorf("lookup: got %d (%s), want 404", rec.Code, rec.Body.String())
			}
			if rec := useInvite(w.e, inv.Token, "dana", "a long enough password"); rec.Code != http.StatusNotFound {
				t.Errorf("use: got %d (%s), want 404", rec.Code, rec.Body.String())
			}
			if got := spaceInvites(t, w, w.bob, "our-boat"); len(got) != 1 || got[0].ID != stays.ID {
				t.Errorf("list = %+v, want only bob's invite %d", got, stays.ID)
			}
			if rec := useInvite(w.e, stays.Token, "dana", "a long enough password"); rec.Code != http.StatusNoContent {
				t.Errorf("bob's invite: got %d (%s), want 204", rec.Code, rec.Body.String())
			}
		})
	}
}
