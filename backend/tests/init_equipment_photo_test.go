package tests

import (
	"path/filepath"
	"strings"
	"testing"

	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #317: the startup file check and the orphan cleanup cover the photo
// of an equipment, because equipment_photos is a registered attachment kind
// (schema 18, #315) — the same coverage the photos of a task get.

// seedEquipmentPhotos creates the database at dbPath with one equipment per
// given photo, each holding the photo row at the given relPath (which the
// caller keeps under that equipment's directory: one photo per equipment at
// most), writing to disk only the files marked onDisk.
func seedEquipmentPhotos(t *testing.T, dbPath string, photos ...attachedFile) {
	t.Helper()
	conn, err := db.InitDB(dbPath, "test", db.BackupConfig{})
	if err != nil {
		t.Fatalf("seed InitDB: %v", err)
	}
	defer conn.Close()

	dir := filepath.Dir(dbPath)
	for _, p := range photos {
		eq := &models.Equipment{Name: "Sailboat"}
		if err := db.CreateEquipment(conn, openSpace(t, conn), eq); err != nil {
			t.Fatalf("CreateEquipment: %v", err)
		}
		if _, err := conn.Exec(
			`INSERT INTO equipment_photos (equipment_id, file_path, original_name) VALUES (?, ?, ?)`,
			eq.ID, p.relPath, filepath.Base(p.relPath),
		); err != nil {
			t.Fatalf("insert equipment photo row: %v", err)
		}
		if p.onDisk {
			writeFile(t, filepath.Join(dir, filepath.FromSlash(p.relPath)), []byte("photo"))
		}
	}
}

func TestInitDB_KeepsAnEquipmentPhotoAndMovesAStrayOne(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "maintenance.db")
	kept := "files/equipments/1/photo/kept.jpg"
	seedEquipmentPhotos(t, dbPath, attachedFile{kept, true})
	stray := "files/equipments/1/photo/stray.jpg"
	writeFile(t, filepath.Join(dir, filepath.FromSlash(stray)), []byte("stray"))

	conn, err := db.InitDB(dbPath, "test", db.BackupConfig{})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	conn.Close()

	assertExists(t, filepath.Join(dir, filepath.FromSlash(kept)), true)
	assertExists(t, filepath.Join(dir, filepath.FromSlash(stray)), false)
	assertExists(t, filepath.Join(dir, "files", ".orphans", "equipments", "1", "photo", "stray.jpg"), true)
	assertExists(t, filepath.Join(dir, "files", ".orphans", "equipments", "1", "photo", "kept.jpg"), false)
}

func TestInitDB_RefusesWhenNoEquipmentPhotoIsFound(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "maintenance.db")
	seedEquipmentPhotos(t, dbPath, attachedFile{"files/equipments/1/photo/gone.jpg", false})

	conn, err := db.InitDB(dbPath, "test", db.BackupConfig{})
	if err == nil {
		conn.Close()
		t.Fatal("InitDB succeeded, want a refusal: the only attached file is a missing equipment photo")
	}
	if want := "references 1 attached file, but it is not in " + filepath.Join(dir, "files"); !strings.Contains(err.Error(), want) {
		t.Errorf("error %q does not contain %q", err.Error(), want)
	}
}

func TestInitDB_StartsAndWarnsWhenAnEquipmentPhotoIsMissing(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "maintenance.db")
	gone := "files/equipments/2/photo/gone.jpg"
	seedEquipmentPhotos(t, dbPath,
		attachedFile{"files/equipments/1/photo/here.jpg", true},
		attachedFile{gone, false},
	)
	logs := captureLog(t)

	conn, err := db.InitDB(dbPath, "test", db.BackupConfig{})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	conn.Close()

	if !strings.Contains(logs.String(), gone) {
		t.Errorf("log %q does not name the missing equipment photo %s", logs.String(), gone)
	}
}

// Issue #365: the startup check and the orphan cleanup cover every photo of an
// equipment, the main one or not.
func TestInitDB_KeepsEveryPhotoOfAnEquipment(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "maintenance.db")
	main := "files/equipments/1/photo/main.jpg"
	seedEquipmentPhotos(t, dbPath, attachedFile{main, true})
	other := "files/equipments/1/photo/other.jpg"
	conn, err := db.InitDB(dbPath, "test", db.BackupConfig{})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	writeFile(t, filepath.Join(dir, filepath.FromSlash(other)), []byte("photo"))
	if _, err := conn.Exec(
		`INSERT INTO equipment_photos (equipment_id, file_path, original_name, position) VALUES (1, ?, 'other.jpg', 1)`, other,
	); err != nil {
		t.Fatalf("insert the second photo: %v", err)
	}
	conn.Close()

	conn, err = db.InitDB(dbPath, "test", db.BackupConfig{})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	conn.Close()

	assertExists(t, filepath.Join(dir, filepath.FromSlash(main)), true)
	assertExists(t, filepath.Join(dir, filepath.FromSlash(other)), true)
}
