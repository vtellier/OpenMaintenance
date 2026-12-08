package tests

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

type memberRow struct {
	Username string `json:"username"`
	Role     string `json:"role"`
}

func listMembers(w spaceWorld, who *http.Cookie, slug string) *httptest.ResponseRecorder {
	return as(w.e, who, http.MethodGet, "/api/spaces/"+slug+"/members", nil)
}

func setRole(w spaceWorld, who *http.Cookie, slug, username, role string) *httptest.ResponseRecorder {
	return as(w.e, who, http.MethodPut, "/api/spaces/"+slug+"/members/"+username, map[string]string{"role": role})
}

func removeMember(w spaceWorld, who *http.Cookie, slug, username string) *httptest.ResponseRecorder {
	return as(w.e, who, http.MethodDelete, "/api/spaces/"+slug+"/members/"+username, nil)
}

// membersOfBoat is "Our boat" with bob its owner, and carol and alice members.
func membersOfBoat(t *testing.T) spaceWorld {
	t.Helper()
	w := newSpaceWorld(t)
	w.addMember(t, "our-boat", "carol", "member")
	w.addMember(t, "our-boat", "alice", "member")
	return w
}

func roles(t *testing.T, w spaceWorld, who *http.Cookie) []memberRow {
	t.Helper()
	return decode[[]memberRow](t, listMembers(w, who, "our-boat"), http.StatusOK)
}

// Issue #233: every member sees the members, owners first, then by username;
// someone outside the space gets 404.
func TestListSpaceMembers_OwnersFirstThenByUsername(t *testing.T) {
	w := membersOfBoat(t)
	if _, err := w.h.DB.Exec(`UPDATE memberships SET role = 'owner' WHERE account_id = (SELECT id FROM accounts WHERE username = 'carol')`); err != nil {
		t.Fatal(err)
	}

	want := []memberRow{{"bob", "owner"}, {"carol", "owner"}, {"alice", "member"}}
	for name, who := range map[string]*http.Cookie{"an owner": w.bob, "a member": w.alice} {
		got := roles(t, w, who)
		if len(got) != len(want) {
			t.Fatalf("%s sees %+v, want %+v", name, got, want)
		}
		for i := range want {
			if got[i] != want[i] {
				t.Errorf("%s sees %+v, want %+v", name, got, want)
				break
			}
		}
	}

	w2 := newSpaceWorld(t)
	for _, slug := range []string{"our-boat", "nowhere"} {
		rec := listMembers(w2, w2.carol, slug)
		if rec.Code != http.StatusNotFound || errorOf(t, rec) != "Space not found" {
			t.Errorf("carol, %s: got %d %s, want 404 Space not found", slug, rec.Code, rec.Body.String())
		}
	}
}

// Issue #233: an owner makes a member an owner, and an owner a member; the
// username can be in any case. The new role counts on the next request.
func TestSetSpaceMemberRole_OwnerChangesRoles(t *testing.T) {
	w := membersOfBoat(t)

	if rec := setRole(w, w.bob, "our-boat", "Carol", "owner"); rec.Code != http.StatusNoContent {
		t.Fatalf("promote: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	// carol is an owner now: she can demote bob, and bob loses the owners' routes.
	if rec := setRole(w, w.carol, "our-boat", "bob", "member"); rec.Code != http.StatusNoContent {
		t.Fatalf("demote another owner: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	if rec := putSpace(w, w.bob, "our-boat", "Mine", "mine"); rec.Code != http.StatusForbidden {
		t.Errorf("bob is a member now: got %d, want 403", rec.Code)
	}
	want := []memberRow{{"carol", "owner"}, {"alice", "member"}, {"bob", "member"}}
	got := roles(t, w, w.carol)
	if len(got) != 3 || got[0] != want[0] || got[1] != want[1] || got[2] != want[2] {
		t.Errorf("members = %+v, want %+v", got, want)
	}
}

// Issue #233: an owner can demote themselves when another owner remains; the
// last owner cannot: 409, and nothing changes.
func TestSetSpaceMemberRole_LastOwnerIs409(t *testing.T) {
	w := membersOfBoat(t)

	rec := setRole(w, w.bob, "our-boat", "bob", "member")
	if rec.Code != http.StatusConflict || errorOf(t, rec) != "A space needs at least one owner." {
		t.Fatalf("got %d %s, want 409 A space needs at least one owner.", rec.Code, rec.Body.String())
	}
	if got := roles(t, w, w.bob); got[0] != (memberRow{"bob", "owner"}) {
		t.Errorf("nothing should change, got %+v", got)
	}

	setRole(w, w.bob, "our-boat", "carol", "owner")
	if rec := setRole(w, w.bob, "our-boat", "bob", "member"); rec.Code != http.StatusNoContent {
		t.Errorf("with another owner: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}

// Issue #233: a member gets 403 "owners only"; a username that is unknown or
// not in the space is 404; a role that is neither owner nor member is 400.
func TestSetSpaceMemberRole_Refusals(t *testing.T) {
	w := membersOfBoat(t)

	rec := setRole(w, w.carol, "our-boat", "carol", "owner")
	if rec.Code != http.StatusForbidden || errorOf(t, rec) != "owners only" {
		t.Errorf("a member: got %d %s, want 403 owners only", rec.Code, rec.Body.String())
	}
	if rec := setRole(w, w.bob, "our-boat", "nobody", "owner"); rec.Code != http.StatusNotFound {
		t.Errorf("unknown username: got %d (%s), want 404", rec.Code, rec.Body.String())
	}
	w2 := newSpaceWorld(t) // carol is not in our-boat there
	if rec := setRole(w2, w2.bob, "our-boat", "carol", "owner"); rec.Code != http.StatusNotFound {
		t.Errorf("not in the space: got %d (%s), want 404", rec.Code, rec.Body.String())
	}
	if rec := setRole(w, w.bob, "our-boat", "carol", "admin"); rec.Code != http.StatusBadRequest {
		t.Errorf("bad role: got %d (%s), want 400", rec.Code, rec.Body.String())
	}
	if rec := as(w.e, w.bob, http.MethodPut, "/api/spaces/our-boat/members/carol", map[string]string{}); rec.Code != http.StatusBadRequest {
		t.Errorf("no role: got %d (%s), want 400", rec.Code, rec.Body.String())
	}
	if rec := setRole(w, w.alice, "my-space", "bob", "owner"); rec.Code != http.StatusNotFound {
		t.Errorf("bob is not in my-space: got %d, want 404", rec.Code)
	}
	if rec := setRole(w, w.carol, "my-space", "bob", "owner"); rec.Code != http.StatusNotFound {
		t.Errorf("carol is not in my-space: got %d, want 404", rec.Code)
	}
}

// Issue #233: an owner removes a member, or another owner; the removed
// account loses access at once.
func TestRemoveSpaceMember_OwnerRemoves(t *testing.T) {
	w := membersOfBoat(t)
	setRole(w, w.bob, "our-boat", "alice", "owner")

	if rec := removeMember(w, w.bob, "our-boat", "Carol"); rec.Code != http.StatusNoContent {
		t.Fatalf("remove a member: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	if rec := listMembers(w, w.carol, "our-boat"); rec.Code != http.StatusNotFound {
		t.Errorf("carol was removed: got %d, want 404", rec.Code)
	}
	if rec := removeMember(w, w.alice, "our-boat", "bob"); rec.Code != http.StatusNoContent {
		t.Fatalf("remove another owner: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	if got := roles(t, w, w.alice); len(got) != 1 || got[0] != (memberRow{"alice", "owner"}) {
		t.Errorf("members = %+v, want alice alone", got)
	}
	if rec := removeMember(w, w.alice, "our-boat", "carol"); rec.Code != http.StatusNotFound {
		t.Errorf("not in the space: got %d, want 404", rec.Code)
	}
	if rec := removeMember(w, w.alice, "our-boat", "nobody"); rec.Code != http.StatusNotFound {
		t.Errorf("unknown: got %d, want 404", rec.Code)
	}
}

// Issue #233: a member leaves; a member removing someone else gets 403; the
// last owner leaving is 409.
func TestRemoveSpaceMember_LeaveAndLastOwner(t *testing.T) {
	w := membersOfBoat(t)

	rec := removeMember(w, w.carol, "our-boat", "alice")
	if rec.Code != http.StatusForbidden || errorOf(t, rec) != "owners only" {
		t.Errorf("a member removing another: got %d %s, want 403 owners only", rec.Code, rec.Body.String())
	}
	if rec := removeMember(w, w.carol, "our-boat", "carol"); rec.Code != http.StatusNoContent {
		t.Fatalf("leave: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	if got := mySpaces(t, w.e, w.carol); len(got) != 0 {
		t.Errorf("carol left: got %+v", got)
	}
	rec = removeMember(w, w.bob, "our-boat", "bob")
	if rec.Code != http.StatusConflict || errorOf(t, rec) != "A space needs at least one owner." {
		t.Errorf("the last owner leaving: got %d %s, want 409", rec.Code, rec.Body.String())
	}
	if got := roles(t, w, w.bob); len(got) != 2 || got[0] != (memberRow{"bob", "owner"}) {
		t.Errorf("nothing should change, got %+v", got)
	}
	// With another owner, the owner can leave.
	setRole(w, w.bob, "our-boat", "alice", "owner")
	if rec := removeMember(w, w.bob, "our-boat", "bob"); rec.Code != http.StatusNoContent {
		t.Errorf("an owner leaving: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}

// Issue #233: the admin's Remove is refused with 409 while the account is the
// last owner of a space, and changes nothing. It goes through once the space
// has another owner, or is deleted; the space stays with its other members.
func TestDeleteAccount_LastOwnerOfASpaceIs409(t *testing.T) {
	w := membersOfBoat(t) // bob owns Our boat alone; carol and alice are members

	rec := as(w.e, w.alice, http.MethodDelete, "/api/accounts/bob", nil)
	if rec.Code != http.StatusConflict || errorOf(t, rec) != "This account is the last owner of a space." {
		t.Fatalf("got %d %s, want 409 This account is the last owner of a space.", rec.Code, rec.Body.String())
	}
	if n := countRows(t, w.h, `SELECT COUNT(*) FROM accounts WHERE username = 'bob'`); n != 1 {
		t.Error("bob must still exist")
	}
	if got := roles(t, w, w.bob); got[0] != (memberRow{"bob", "owner"}) || len(got) != 3 {
		t.Errorf("nothing should change, got %+v", got)
	}

	setRole(w, w.bob, "our-boat", "carol", "owner")
	if rec := as(w.e, w.alice, http.MethodDelete, "/api/accounts/bob", nil); rec.Code != http.StatusNoContent {
		t.Fatalf("with another owner: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	if got := roles(t, w, w.carol); len(got) != 2 || got[0] != (memberRow{"carol", "owner"}) {
		t.Errorf("the space stays with its other members, got %+v", got)
	}
}

// Issue #233: an account that is the only member and owner of a space is
// refused too, until the space is deleted.
func TestDeleteAccount_OnlyMemberOfASpace(t *testing.T) {
	w := newSpaceWorld(t) // bob is alone in Our boat

	if rec := as(w.e, w.alice, http.MethodDelete, "/api/accounts/bob", nil); rec.Code != http.StatusConflict {
		t.Fatalf("got %d (%s), want 409", rec.Code, rec.Body.String())
	}
	if rec := as(w.e, w.bob, http.MethodDelete, "/api/spaces/our-boat", nil); rec.Code != http.StatusNoContent {
		t.Fatalf("delete the space: got %d (%s)", rec.Code, rec.Body.String())
	}
	if rec := as(w.e, w.alice, http.MethodDelete, "/api/accounts/bob", nil); rec.Code != http.StatusNoContent {
		t.Errorf("once the space is deleted: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}
