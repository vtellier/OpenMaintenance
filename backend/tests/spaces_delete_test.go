package tests

import (
	"net/http"
	"path/filepath"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

func countRows(t *testing.T, h *handlers.Handler, query string, args ...any) int {
	t.Helper()
	var n int
	if err := h.DB.QueryRow(query, args...).Scan(&n); err != nil {
		t.Fatalf("%s: %v", query, err)
	}
	return n
}

// Issue #233: deleting a space deletes, in one transaction, its equipments
// with their tasks, interventions, documents and photos (the tasks' too), its groups, its
// memberships and its pending invites, and removes the files once committed.
// Other spaces, the accounts and the admin's invites are untouched.
func TestDeleteSpace_WithItsDataAndFiles(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	// Seeded while the instance is open, as the upgrade finds it: all in My space.
	eq := seedEquipment(t, h)
	task := seedTask(t, h, eq)
	inv := seedIntervention(t, h, eq, task)
	other := seedEquipment(t, h) // will move to Our boat
	otherTask := seedTask(t, h, other)
	otherInv := seedIntervention(t, h, other, otherTask)
	for _, id := range []int{eq, other} {
		if rec := uploadDoc(t, e, id, "manual.pdf", []byte("manual")); rec.Code != http.StatusCreated {
			t.Fatalf("upload document: %d (%s)", rec.Code, rec.Body.String())
		}
	}
	for _, id := range []int{inv, otherInv} {
		if rec := uploadPhoto(t, e, id, "photo.png", pngBytes); rec.Code != http.StatusCreated {
			t.Fatalf("upload photo: %d (%s)", rec.Code, rec.Body.String())
		}
	}
	for _, id := range []int{task, otherTask} {
		if rec := uploadTaskPhoto(t, e, id, "task-photo.png", pngBytes); rec.Code != http.StatusCreated {
			t.Fatalf("upload task photo: %d (%s)", rec.Code, rec.Body.String())
		}
	}
	if err := db.CreateGroup(h.DB, openSpace(t, h.DB), &models.Group{Name: "Winches"}); err != nil {
		t.Fatal(err)
	}

	alice := seedAccount(t, h, "alice", goodPassword, true) // owner of My space
	seedAccount(t, h, "bob", goodPassword, false)
	aliceSession := signIn(t, e, "alice", goodPassword)
	bobSession := signIn(t, e, "bob", goodPassword)
	boat := createSpace(t, e, bobSession, "Our boat")
	if _, err := h.DB.Exec(`UPDATE equipments SET space_id = (SELECT id FROM spaces WHERE slug = ?) WHERE id = ?`, boat.Slug, other); err != nil {
		t.Fatal(err)
	}
	if _, err := h.DB.Exec(`INSERT INTO groups (name, icon, space_id) VALUES ('Sails', 'x', (SELECT id FROM spaces WHERE slug = 'our-boat'))`); err != nil {
		t.Fatal(err)
	}
	// Two invites: one into My space, one of the admin's (into no space).
	if _, _, _, err := db.CreateInvite(h.DB, alice.ID, time.Now()); err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := db.CreateInvite(h.DB, alice.ID, time.Now()); err != nil {
		t.Fatal(err)
	}
	if _, err := h.DB.Exec(`UPDATE invites SET space_id = (SELECT id FROM spaces WHERE slug = 'my-space') WHERE id = (SELECT MIN(id) FROM invites)`); err != nil {
		t.Fatal(err)
	}

	rec := as(e, aliceSession, http.MethodDelete, "/api/spaces/my-space", nil)

	if rec.Code != http.StatusNoContent {
		t.Fatalf("got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	mySpace := countRows(t, h, `SELECT COUNT(*) FROM spaces WHERE slug = 'my-space'`)
	if mySpace != 0 {
		t.Error("the space is still there")
	}
	for table, want := range map[string]int{
		"equipments": 1, "groups": 1, "tasks": 1, "interventions": 1,
		"equipment_files": 1, "intervention_files": 1, "task_files": 1, "memberships": 1, "accounts": 2, "invites": 1,
	} {
		if got := countRows(t, h, `SELECT COUNT(*) FROM `+table); got != want {
			t.Errorf("%s has %d rows, want %d (only Our boat's, the accounts and the admin's invite)", table, got, want)
		}
	}
	if n := countRows(t, h, `SELECT COUNT(*) FROM equipments WHERE id = ?`, other); n != 1 {
		t.Error("Our boat's equipment must stay")
	}
	if n := countFiles(t, filepath.Join(baseDir, "files", "equipments", itoa(eq))); n != 0 {
		t.Errorf("%d files of the deleted space remain on disk", n)
	}
	if n := countFiles(t, filepath.Join(baseDir, "files", "equipments", itoa(other))); n != 3 {
		t.Errorf("Our boat's equipment has %d files, want its document, its intervention photo and its task photo", n)
	}
	if got := mySpaces(t, e, aliceSession); len(got) != 0 {
		t.Errorf("alice is left with %+v, want no space", got)
	}
	if got := mySpaces(t, e, bobSession); len(got) != 1 || got[0].Slug != "our-boat" {
		t.Errorf("bob sees %+v, want Our boat", got)
	}
}

// Issue #233: a member who is not an owner gets 403 "owners only", someone
// outside the space 404; nothing is deleted.
func TestDeleteSpace_OwnersOnly(t *testing.T) {
	w := newSpaceWorld(t)
	w.addMember(t, "our-boat", "carol", "member")

	rec := as(w.e, w.carol, http.MethodDelete, "/api/spaces/our-boat", nil)
	if rec.Code != http.StatusForbidden || errorOf(t, rec) != "owners only" {
		t.Errorf("a member: got %d %s, want 403 owners only", rec.Code, rec.Body.String())
	}
	rec = as(w.e, w.alice, http.MethodDelete, "/api/spaces/our-boat", nil)
	if rec.Code != http.StatusNotFound || errorOf(t, rec) != "Space not found" {
		t.Errorf("outside the space: got %d %s, want 404 Space not found", rec.Code, rec.Body.String())
	}
	if rec := as(w.e, w.bob, http.MethodDelete, "/api/spaces/nowhere", nil); rec.Code != http.StatusNotFound {
		t.Errorf("no such space: got %d, want 404", rec.Code)
	}
	if got := mySpaces(t, w.e, w.bob); len(got) != 1 {
		t.Errorf("nothing should be deleted, bob has %+v", got)
	}
}
