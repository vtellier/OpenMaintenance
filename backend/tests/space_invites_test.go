package tests

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

const inviteJoinRoute = "/api/invite/join"

func joinWith(w spaceWorld, who *http.Cookie, token string) *httptest.ResponseRecorder {
	return as(w.e, who, http.MethodPost, inviteJoinRoute, map[string]string{"token": token})
}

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

// Issue #233: someone signed in joins with the account they have: 200 with the
// space's slug, name and their role (member, never owner); the invite is used
// up; they stay signed in.
func TestJoinSpaceByInvite_SignedInAccountBecomesAMember(t *testing.T) {
	w := newSpaceWorld(t)
	freezeClock(w.h)
	inv := spaceInvite(t, w, w.bob, "our-boat")

	got := decode[spaceRow](t, joinWith(w, w.carol, inv.Token), http.StatusOK)

	if got.Slug != "our-boat" || got.Name != "Our boat" || got.roleOr("") != "member" {
		t.Errorf("got %+v, want our-boat, Our boat, member", got)
	}
	if mine := mySpaces(t, w.e, w.carol); len(mine) != 1 || mine[0].Slug != "our-boat" || mine[0].roleOr("") != "member" {
		t.Errorf("carol's spaces = %+v, want our-boat as member", mine)
	}
	if rec := joinWith(w, w.alice, inv.Token); rec.Code != http.StatusNotFound {
		t.Errorf("second use: got %d (%s), want 404", rec.Code, rec.Body.String())
	}
	if got := spaceInvites(t, w, w.bob, "our-boat"); len(got) != 0 {
		t.Errorf("pending = %+v, want none once used", got)
	}
}

// Issue #233: an account already in the space gets 409 with the code
// already_member and the space's slug; the invite stays valid.
func TestJoinSpaceByInvite_AlreadyAMemberIs409AndKeepsTheInvite(t *testing.T) {
	w := newSpaceWorld(t)
	freezeClock(w.h)
	w.addMember(t, "our-boat", "carol", "owner")
	inv := spaceInvite(t, w, w.bob, "our-boat")

	rec := joinWith(w, w.carol, inv.Token)

	var body struct {
		Code, Slug string
	}
	if rec.Code != http.StatusConflict || errorOf(t, rec) == "" || codeOf(t, rec) != "already_member" {
		t.Fatalf("got %d (%s), want 409 with code already_member", rec.Code, rec.Body.String())
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil || body.Slug != "our-boat" {
		t.Errorf("body %s, want slug our-boat", rec.Body.String())
	}
	if n := countOf(t, w.h, `SELECT COUNT(*) FROM memberships m JOIN accounts a ON a.id = m.account_id WHERE a.username = 'carol' AND m.role = 'owner'`); n != 1 {
		t.Errorf("carol owns %d spaces, want her role in our-boat unchanged (owner)", n)
	}
	if rec := joinWith(w, w.alice, inv.Token); rec.Code != http.StatusOK {
		t.Errorf("the invite after the 409: got %d (%s), want 200 for another account", rec.Code, rec.Body.String())
	}
}

// Issue #233: the admin's invite creates an account: joining with it answers
// 404 "sign out", and it stays valid. Unknown, expired and cancelled tokens are
// 404 too.
func TestJoinSpaceByInvite_InvalidInvitesAre404(t *testing.T) {
	w := newSpaceWorld(t)
	freezeClock(w.h)
	admins := newInvite(t, w.e, w.alice)
	cancelled := spaceInvite(t, w, w.bob, "our-boat")
	expired := spaceInvite(t, w, w.bob, "our-boat")
	if _, err := w.h.DB.Exec(`DELETE FROM invites WHERE id = ?`, cancelled.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := w.h.DB.Exec(`UPDATE invites SET expires_at = ? WHERE id = ?`, w.h.Now().Add(-time.Second).UTC(), expired.ID); err != nil {
		t.Fatal(err)
	}

	for name, token := range map[string]string{
		"the admin's": admins.Token, "unknown": strings.Repeat("A", 43), "cancelled": cancelled.Token, "expired": expired.Token, "empty": "",
	} {
		if rec := joinWith(w, w.carol, token); rec.Code != http.StatusNotFound {
			t.Errorf("%s: got %d (%s), want 404", name, rec.Code, rec.Body.String())
		}
	}
	if rec := useInvite(w.e, admins.Token, "dana", "a long enough password"); rec.Code != http.StatusNoContent {
		t.Errorf("the admin's invite after the join: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}

// Issue #233: the route is for signed-in accounts: 401 without a session and
// on an open instance.
func TestJoinSpaceByInvite_NeedsAnAccount(t *testing.T) {
	e, _, _ := newTestServer(t)
	if rec := do(e, http.MethodPost, inviteJoinRoute, map[string]string{"token": "x"}); rec.Code != http.StatusUnauthorized {
		t.Errorf("open instance: got %d (%s), want 401", rec.Code, rec.Body.String())
	}
	w := newSpaceWorld(t)
	if rec := joinWith(w, nil, "x"); rec.Code != http.StatusUnauthorized {
		t.Errorf("no session: got %d (%s), want 401", rec.Code, rec.Body.String())
	}
}

// Issue #233 and #226: invalid tokens sent to the join route count on the link
// counter of the client IP, as for the lookup; while it waits, even a valid
// invite is refused with 429. A valid token, joined or not, counts for nothing.
func TestJoinSpaceByInvite_InvalidTokensMakeTheIPWait(t *testing.T) {
	const ip = "203.0.113.7:4000"
	w := newSpaceWorld(t)
	freezeClock(w.h)
	w.h.AllowInsecureSignIn = true
	w.addMember(t, "our-boat", "carol", "member")
	inv := spaceInvite(t, w, w.bob, "our-boat")
	admins := newInvite(t, w.e, w.alice)
	body := func(token string) string { return `{"token":"` + token + `"}` }

	for _, token := range []string{inv.Token, admins.Token, inv.Token} { // valid tokens: already a member, the admin's
		if rec := post(w.e, http.MethodPost, inviteJoinRoute, ip, body(token), w.carol); rec.Code == http.StatusTooManyRequests {
			t.Fatalf("a valid token counted: %d (%s)", rec.Code, rec.Body.String())
		}
	}
	for i := 1; i <= 5; i++ {
		if rec := post(w.e, http.MethodPost, inviteJoinRoute, ip, body(strings.Repeat("A", 43)), w.carol); rec.Code != http.StatusNotFound {
			t.Fatalf("invalid token %d: got %d (%s), want 404", i, rec.Code, rec.Body.String())
		}
	}
	expectWaiting(t, post(w.e, http.MethodPost, inviteJoinRoute, ip, body(inv.Token), w.alice), "60")
	expectWaiting(t, post(w.e, http.MethodPost, inviteLookupRoute, ip, body(inv.Token)), "60")
}

func cancelInvite(w spaceWorld, who *http.Cookie, id int) *httptest.ResponseRecorder {
	return as(w.e, who, http.MethodDelete, "/api/invites/"+itoa(id), nil)
}

// Issue #233: any owner of the space cancels an invite into it: 204, the invite
// stops working and leaves the list.
func TestDeleteInvite_AnyOwnerCancelsAnInviteIntoTheirSpace(t *testing.T) {
	w := newSpaceWorld(t)
	freezeClock(w.h)
	w.addMember(t, "our-boat", "carol", "owner")
	inv := spaceInvite(t, w, w.bob, "our-boat")

	if rec := cancelInvite(w, w.carol, inv.ID); rec.Code != http.StatusNoContent {
		t.Fatalf("another owner: got %d (%s), want 204", rec.Code, rec.Body.String())
	}

	if got := spaceInvites(t, w, w.bob, "our-boat"); len(got) != 0 {
		t.Errorf("pending = %+v, want none", got)
	}
	if rec := do(w.e, http.MethodPost, inviteLookupRoute, map[string]string{"token": inv.Token}); rec.Code != http.StatusNotFound {
		t.Errorf("lookup of the cancelled invite: got %d, want 404", rec.Code)
	}
	if rec := cancelInvite(w, w.bob, inv.ID); rec.Code != http.StatusNotFound {
		t.Errorf("cancelled twice: got %d, want 404", rec.Code)
	}
}

// Issue #233: who may cancel what. An invite into a space is the owners' of
// that space alone: 404 for anyone outside it, the admin included, 403 "owners
// only" for a member. The admin's invites are the admin's: a plain account is
// told 404, as for an invite that does not exist.
func TestDeleteInvite_OnlyWhoMayKnowTheInvite(t *testing.T) {
	w := newSpaceWorld(t)
	freezeClock(w.h)
	w.addMember(t, "our-boat", "carol", "member")
	into := spaceInvite(t, w, w.bob, "our-boat")
	admins := newInvite(t, w.e, w.alice)
	seedAccount(t, w.h, "dave", goodPassword, false)
	dave := signIn(t, w.e, "dave", goodPassword)

	tests := []struct {
		name string
		who  *http.Cookie
		id   int
		code int
	}{
		{"a member who is not an owner", w.carol, into.ID, http.StatusForbidden},
		{"the admin, outside the space", w.alice, into.ID, http.StatusNotFound},
		{"an account outside the space", dave, into.ID, http.StatusNotFound},
		{"an owner, for the admin's invite", w.bob, admins.ID, http.StatusNotFound},
		{"an owner, for an unknown id", w.bob, 9999, http.StatusNotFound},
		{"no session", nil, into.ID, http.StatusUnauthorized},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rec := cancelInvite(w, tt.who, tt.id)
			if rec.Code != tt.code {
				t.Errorf("got %d (%s), want %d", rec.Code, rec.Body.String(), tt.code)
			}
			if tt.code == http.StatusForbidden && errorOf(t, rec) != "owners only" {
				t.Errorf("body %s, want owners only", rec.Body.String())
			}
		})
	}
	if n := countOf(t, w.h, `SELECT COUNT(*) FROM invites`); n != 2 {
		t.Errorf("%d invites remain, want both of them: none of those requests may cancel", n)
	}
	if rec := cancelInvite(w, w.alice, admins.ID); rec.Code != http.StatusNoContent {
		t.Errorf("the admin cancels the admin's: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	if rec := cancelInvite(w, w.bob, into.ID); rec.Code != http.StatusNoContent {
		t.Errorf("an owner cancels one into the space: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}

// Issue #233: an admin who owns a space cancels its invites as any owner does.
func TestDeleteInvite_AnAdminWhoOwnsTheSpace(t *testing.T) {
	w := newSpaceWorld(t)
	freezeClock(w.h)
	inv := spaceInvite(t, w, w.alice, "my-space")

	if rec := cancelInvite(w, w.alice, inv.ID); rec.Code != http.StatusNoContent {
		t.Errorf("got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}

// Issue #233: cancelling is 401 on an open instance.
func TestDeleteInvite_OpenInstanceIs401(t *testing.T) {
	e, _, _ := newTestServer(t)
	if rec := do(e, http.MethodDelete, "/api/invites/1", nil); rec.Code != http.StatusUnauthorized {
		t.Errorf("got %d (%s), want 401", rec.Code, rec.Body.String())
	}
}
