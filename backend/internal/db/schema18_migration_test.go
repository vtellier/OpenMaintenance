package db

import (
	"database/sql"
	"path/filepath"
	"testing"
	"time"
)

// Issue #315: schema v18 adds the set-aside columns of a task, the drawing
// of a space and the equipment_photos table (doc/data-model.md "Upgrade
// (schema 18)"). No existing row changes: no task is set aside, every space
// draws none, and the table is empty.
func TestMigrateV18_AddsSetAsideDrawingAndEquipmentPhotos(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 17)
	now := time.Now()
	mustExec(t, old, `INSERT INTO equipments (id, name, description, created_at, updated_at) VALUES (1, 'Sailboat', '', ?, ?)`, now, now)
	mustExec(t, old, `INSERT INTO tasks (id, equipment_id, name, description, months_interval, created_at, updated_at) VALUES (1, 1, 'Hull', '', 12, ?, ?)`, now, now)
	mustExec(t, old, `INSERT INTO interventions (id, task_id, equipment_id, date, created_at, updated_at) VALUES (1, 1, 1, '2026-06-25', ?, ?)`, now, now)
	if n := countRows(t, old, `SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'equipment_photos'`); n != 0 {
		t.Fatal("equipment_photos exists at schema 17")
	}
	old.Close()

	database := migrateFromV12(t, path)

	if v, _, err := readSchemaVersion(database); err != nil || v != 19 {
		t.Fatalf("schema_version = %d (%v), want 19", v, err)
	}

	// No task is set aside: the four columns are there and NULL.
	var reason, note, until, since sql.NullString
	if err := database.QueryRow(`SELECT aside_reason, aside_note, aside_until, aside_since FROM tasks WHERE id = 1`).Scan(&reason, &note, &until, &since); err != nil {
		t.Fatalf("read the set-aside columns: %v", err)
	}
	if reason.Valid || note.Valid || until.Valid || since.Valid {
		t.Errorf("an existing task is set aside after the upgrade: %v %v %v %v", reason, note, until, since)
	}

	// Every space draws none.
	var drawing string
	if err := database.QueryRow(`SELECT drawing FROM spaces WHERE slug = 'my-space'`).Scan(&drawing); err != nil {
		t.Fatalf("read drawing: %v", err)
	}
	if drawing != "none" {
		t.Errorf("drawing = %q, want %q", drawing, "none")
	}

	// The table is empty, and takes one photo per equipment at most.
	if n := countRows(t, database, `SELECT COUNT(*) FROM equipment_photos`); n != 0 {
		t.Errorf("equipment_photos has %d rows after the upgrade, want 0", n)
	}
	mustExec(t, database, `INSERT INTO equipment_photos (equipment_id, file_path, original_name) VALUES (1, 'files/equipments/1/photo/a.jpg', 'a.jpg')`)
	var uploadedAt time.Time
	if err := database.QueryRow(`SELECT uploaded_at FROM equipment_photos`).Scan(&uploadedAt); err != nil || uploadedAt.IsZero() {
		t.Errorf("uploaded_at = %v (%v), want a default timestamp", uploadedAt, err)
	}
	if _, err := database.Exec(`INSERT INTO equipment_photos (equipment_id, file_path, original_name) VALUES (1, 'files/equipments/1/photo/b.jpg', 'b.jpg')`); err == nil {
		t.Error("a second photo for one equipment was accepted")
	}
	if _, err := database.Exec(`INSERT INTO equipment_photos (equipment_id, file_path, original_name) VALUES (2, 'files/equipments/1/photo/a.jpg', 'a.jpg')`); err == nil {
		t.Error("a second row with the same file_path was accepted")
	}

	// The data survives.
	for table, want := range map[string]int{"equipments": 1, "tasks": 1, "interventions": 1, "spaces": 1} {
		if n := countRows(t, database, `SELECT COUNT(*) FROM `+table); n != want {
			t.Errorf("%s has %d rows after the upgrade, want %d", table, n, want)
		}
	}
}

// Issue #315: a second open changes nothing: the values written after the
// upgrade survive it.
func TestMigrateV18_SecondOpenChangesNothing(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 17)
	now := time.Now()
	mustExec(t, old, `INSERT INTO equipments (id, name, description, created_at, updated_at) VALUES (1, 'Sailboat', '', ?, ?)`, now, now)
	mustExec(t, old, `INSERT INTO tasks (id, equipment_id, name, description, months_interval, created_at, updated_at) VALUES (1, 1, 'Hull', '', 12, ?, ?)`, now, now)
	old.Close()

	first := migrateFromV12(t, path)
	mustExec(t, first, `UPDATE tasks SET aside_reason = 'part', aside_note = 'Rigger', aside_until = '2027-06-01', aside_since = '2026-12-24' WHERE id = 1`)
	mustExec(t, first, `UPDATE spaces SET drawing = 'boat' WHERE slug = 'my-space'`)
	mustExec(t, first, `INSERT INTO equipment_photos (equipment_id, file_path, original_name) VALUES (1, 'files/equipments/1/photo/a.jpg', 'a.jpg')`)
	writeFile(t, path, "files/equipments/1/photo/a.jpg")
	first.Close()

	second := migrateFromV12(t, path)
	if v, _, err := readSchemaVersion(second); err != nil || v != 19 {
		t.Fatalf("schema_version = %d (%v), want 19", v, err)
	}
	var reason, note, until, since sql.NullString
	if err := second.QueryRow(`SELECT aside_reason, aside_note, aside_until, aside_since FROM tasks WHERE id = 1`).Scan(&reason, &note, &until, &since); err != nil {
		t.Fatalf("read the set-aside columns: %v", err)
	}
	if !reason.Valid || reason.String != "part" || note.String != "Rigger" || until.String != "2027-06-01" || since.String != "2026-12-24" {
		t.Errorf("the second open lost the set-aside values: %v %v %v %v", reason, note, until, since)
	}
	var drawing string
	if err := second.QueryRow(`SELECT drawing FROM spaces WHERE slug = 'my-space'`).Scan(&drawing); err != nil || drawing != "boat" {
		t.Errorf("drawing = %q (%v), want %q", drawing, err, "boat")
	}
	if n := countRows(t, second, `SELECT COUNT(*) FROM equipment_photos`); n != 1 {
		t.Errorf("equipment_photos has %d rows after a second open, want 1", n)
	}
}
