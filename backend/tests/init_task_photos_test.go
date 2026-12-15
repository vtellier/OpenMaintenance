package tests

import (
	"path/filepath"
	"strings"
	"testing"

	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #26: the startup file check and the orphan cleanup cover the photos of
// a task, because task_files is a registered attachment kind.

// seedTaskPhotos creates the database at dbPath with a task holding one photo
// row per given file, writing to disk only the files marked onDisk.
func seedTaskPhotos(t *testing.T, dbPath string, photos ...attachedFile) {
	t.Helper()
	conn, err := db.InitDB(dbPath, "test", db.BackupConfig{})
	if err != nil {
		t.Fatalf("seed InitDB: %v", err)
	}
	defer conn.Close()

	eq := &models.Equipment{Name: "Sailboat"}
	if err := db.CreateEquipment(conn, openSpace(t, conn), eq); err != nil {
		t.Fatalf("CreateEquipment: %v", err)
	}
	months := 6
	task := &models.Task{EquipmentID: eq.ID, Name: "Antifouling", MonthsInterval: &months}
	if err := db.CreateTask(conn, openSpace(t, conn).ID, task); err != nil {
		t.Fatalf("CreateTask: %v", err)
	}
	dir := filepath.Dir(dbPath)
	for _, p := range photos {
		if _, err := conn.Exec(
			`INSERT INTO task_files (task_id, file_path, original_name) VALUES (?, ?, ?)`,
			task.ID, p.relPath, filepath.Base(p.relPath),
		); err != nil {
			t.Fatalf("insert task photo row: %v", err)
		}
		if p.onDisk {
			writeFile(t, filepath.Join(dir, filepath.FromSlash(p.relPath)), []byte("photo"))
		}
	}
}

func TestInitDB_KeepsATaskPhotoAndMovesAStrayOne(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "maintenance.db")
	kept := "files/equipments/1/tasks/1/kept.jpg"
	seedTaskPhotos(t, dbPath, attachedFile{kept, true})
	stray := "files/equipments/1/tasks/1/stray.jpg"
	writeFile(t, filepath.Join(dir, filepath.FromSlash(stray)), []byte("stray"))

	conn, err := db.InitDB(dbPath, "test", db.BackupConfig{})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	conn.Close()

	assertExists(t, filepath.Join(dir, filepath.FromSlash(kept)), true)
	assertExists(t, filepath.Join(dir, filepath.FromSlash(stray)), false)
	assertExists(t, filepath.Join(dir, "files", ".orphans", "equipments", "1", "tasks", "1", "stray.jpg"), true)
	assertExists(t, filepath.Join(dir, "files", ".orphans", "equipments", "1", "tasks", "1", "kept.jpg"), false)
}

func TestInitDB_RefusesWhenNoTaskPhotoIsFound(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "maintenance.db")
	seedTaskPhotos(t, dbPath, attachedFile{"files/equipments/1/tasks/1/gone.jpg", false})

	conn, err := db.InitDB(dbPath, "test", db.BackupConfig{})
	if err == nil {
		conn.Close()
		t.Fatal("InitDB succeeded, want a refusal: the only attached file is a missing task photo")
	}
	if want := "references 1 attached file, but it is not in " + filepath.Join(dir, "files"); !strings.Contains(err.Error(), want) {
		t.Errorf("error %q does not contain %q", err.Error(), want)
	}
}

func TestInitDB_StartsAndWarnsWhenSomeTaskPhotosAreMissing(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "maintenance.db")
	gone := "files/equipments/1/tasks/1/gone.jpg"
	seedTaskPhotos(t, dbPath, attachedFile{"files/equipments/1/tasks/1/here.jpg", true}, attachedFile{gone, false})
	logs := captureLog(t)

	conn, err := db.InitDB(dbPath, "test", db.BackupConfig{})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	conn.Close()

	if !strings.Contains(logs.String(), gone) {
		t.Errorf("log %q does not name the missing task photo %s", logs.String(), gone)
	}
}
