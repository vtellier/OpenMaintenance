package tests

import (
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/vtellier/OpenMaintenance/internal/handlers"
)

// Issue #315: deleting an equipment deletes its photo too — its row and its
// file (doc/file-storage.md, "Entity deletion cascade") — and deleting a
// space does the same through each of its equipments.

// seedEquipmentPhoto inserts the row of an equipment's photo and writes its
// file under the equipment's directory; there is no upload route for it yet.
func seedEquipmentPhoto(t *testing.T, h *handlers.Handler, baseDir string, equipmentID int) {
	t.Helper()
	rel := "files/equipments/" + itoa(equipmentID) + "/photo/a.jpg"
	if _, err := h.DB.Exec(`INSERT INTO equipment_photos (equipment_id, file_path, original_name) VALUES (?, ?, 'a.jpg')`, equipmentID, rel); err != nil {
		t.Fatalf("seed the equipment photo row: %v", err)
	}
	abs := filepath.Join(baseDir, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		t.Fatalf("make the photo directory: %v", err)
	}
	if err := os.WriteFile(abs, pngBytes, 0o644); err != nil {
		t.Fatalf("write the photo file: %v", err)
	}
}

// Issue #315: DELETE /api/equipments/{id} removes the equipment_photos row
// and the equipment's directory, photo included.
func TestDeleteEquipment_CascadesItsPhoto(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eq := seedEquipment(t, h)
	seedEquipmentPhoto(t, h, baseDir, eq)

	rec := send(t, e, http.MethodDelete, "/api/equipments/"+itoa(eq), nil)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("delete: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	if n := countRows(t, h, `SELECT COUNT(*) FROM equipment_photos WHERE equipment_id = ?`, eq); n != 0 {
		t.Errorf("equipment_photos has %d rows for the deleted equipment, want 0", n)
	}
	if n := countFiles(t, filepath.Join(baseDir, "files", "equipments", itoa(eq))); n != 0 {
		t.Errorf("%d files of the deleted equipment remain on disk, want 0", n)
	}
}

// Issue #315: DELETE /api/spaces/{slug} removes the equipment_photos rows of
// its equipments and their files, like deleting each equipment does.
func TestDeleteSpace_CascadesEquipmentPhotos(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eq := seedEquipment(t, h)
	seedEquipmentPhoto(t, h, baseDir, eq)

	seedAccount(t, h, "alice", goodPassword, true) // owner of My space
	aliceSession := signIn(t, e, "alice", goodPassword)

	rec := as(e, aliceSession, http.MethodDelete, "/api/spaces/my-space", nil)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("delete: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	if n := countRows(t, h, `SELECT COUNT(*) FROM equipment_photos`); n != 0 {
		t.Errorf("equipment_photos has %d rows after the space delete, want 0", n)
	}
	if n := countFiles(t, filepath.Join(baseDir, "files", "equipments", itoa(eq))); n != 0 {
		t.Errorf("%d files of the deleted space remain on disk, want 0", n)
	}
}

// Issue #365: every photo of an equipment goes with it, and with its space,
// the main one or not.
func TestDeleteEquipmentAndSpace_CascadeAllThePhotos(t *testing.T) {
	for _, path := range []string{"/api/equipments/", "/api/spaces/my-space"} {
		t.Run(path, func(t *testing.T) {
			e, h, baseDir := newTestServer(t)
			eq := seedEquipment(t, h)
			mustAddEquipmentPhoto(t, e, eq, "plate.png")
			mustAddEquipmentPhoto(t, e, eq, "purchase.png")
			seedAccount(t, h, "alice", goodPassword, true) // owner of My space
			session := signIn(t, e, "alice", goodPassword)
			target := path
			if path == "/api/equipments/" {
				target += itoa(eq)
			}

			rec := as(e, session, http.MethodDelete, target, nil)

			if rec.Code != http.StatusNoContent {
				t.Fatalf("delete: got %d (%s), want 204", rec.Code, rec.Body.String())
			}
			if n := countRows(t, h, `SELECT COUNT(*) FROM equipment_photos`); n != 0 {
				t.Errorf("equipment_photos has %d rows after the delete, want 0", n)
			}
			if n := countFiles(t, filepath.Join(baseDir, "files", "equipments", itoa(eq))); n != 0 {
				t.Errorf("%d files remain on disk, want 0", n)
			}
		})
	}
}
