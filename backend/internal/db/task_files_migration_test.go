package db

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

// Issue #26: schema v15 adds task_files, the photos of a task. The upgrade
// changes no existing row.
// writeFile puts a file under the base directory of the database at path.
func writeFile(t *testing.T, dbPath, rel string) {
	t.Helper()
	abs := filepath.Join(filepath.Dir(dbPath), filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(abs, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestMigrateV15_CreatesTaskFilesAndKeepsTheData(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 14)
	now := time.Now()
	mustExec(t, old, `INSERT INTO equipments (id, name, description, created_at, updated_at) VALUES (1, 'Sailboat', '', ?, ?)`, now, now)
	mustExec(t, old, `INSERT INTO tasks (id, equipment_id, name, description, created_at, updated_at) VALUES (1, 1, 'Hull', '', ?, ?)`, now, now)
	mustExec(t, old, `INSERT INTO interventions (id, task_id, equipment_id, date, created_at, updated_at) VALUES (1, 1, 1, '2026-06-25', ?, ?)`, now, now)
	mustExec(t, old, `INSERT INTO intervention_files (intervention_id, file_path, original_name) VALUES (1, 'files/equipments/1/interventions/1/a.jpg', 'a.jpg')`)
	if n := countRows(t, old, `SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'task_files'`); n != 0 {
		t.Fatal("task_files exists at schema 14")
	}
	old.Close()
	writeFile(t, path, "files/equipments/1/interventions/1/a.jpg")

	database := migrateFromV12(t, path)

	if v, _, err := readSchemaVersion(database); err != nil || v != CurrentSchemaVersion {
		t.Fatalf("schema_version = %d (%v), want %d", v, err, CurrentSchemaVersion)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM task_files`); n != 0 {
		t.Errorf("task_files has %d rows after the upgrade, want 0", n)
	}
	for table, want := range map[string]int{"equipments": 1, "tasks": 1, "interventions": 1, "intervention_files": 1} {
		if n := countRows(t, database, `SELECT COUNT(*) FROM `+table); n != want {
			t.Errorf("%s has %d rows after the upgrade, want %d", table, n, want)
		}
	}

	// The table takes a photo of a task, and file_path is its primary key.
	mustExec(t, database, `INSERT INTO task_files (task_id, file_path, original_name) VALUES (1, 'files/equipments/1/tasks/1/a.jpg', 'a.jpg')`)
	var uploadedAt time.Time
	if err := database.QueryRow(`SELECT uploaded_at FROM task_files`).Scan(&uploadedAt); err != nil || uploadedAt.IsZero() {
		t.Errorf("uploaded_at = %v (%v), want a default timestamp", uploadedAt, err)
	}
	if _, err := database.Exec(`INSERT INTO task_files (task_id, file_path, original_name) VALUES (1, 'files/equipments/1/tasks/1/a.jpg', 'b.jpg')`); err == nil {
		t.Error("a second row with the same file_path was accepted")
	}
}

func TestMigrateV15_SecondOpenChangesNothing(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 14)
	now := time.Now()
	mustExec(t, old, `INSERT INTO equipments (id, name, description, created_at, updated_at) VALUES (1, 'Sailboat', '', ?, ?)`, now, now)
	mustExec(t, old, `INSERT INTO tasks (id, equipment_id, name, description, created_at, updated_at) VALUES (1, 1, 'Hull', '', ?, ?)`, now, now)
	old.Close()

	first := migrateFromV12(t, path)
	writeFile(t, path, "files/equipments/1/tasks/1/a.jpg")
	mustExec(t, first, `INSERT INTO task_files (task_id, file_path, original_name) VALUES (1, 'files/equipments/1/tasks/1/a.jpg', 'a.jpg')`)
	first.Close()
	second := migrateFromV12(t, path)

	if v, _, err := readSchemaVersion(second); err != nil || v != CurrentSchemaVersion {
		t.Fatalf("schema_version = %d (%v), want %d", v, err, CurrentSchemaVersion)
	}
	if n := countRows(t, second, `SELECT COUNT(*) FROM task_files`); n != 1 {
		t.Errorf("task_files has %d rows after a second open, want 1", n)
	}
}
