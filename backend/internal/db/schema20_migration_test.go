package db

import (
	"database/sql"
	"path/filepath"
	"testing"
	"time"
)

// Issue #365: schema v20 rebuilds equipment_photos to hold several photos per
// equipment (doc/data-model.md "Upgrade (schema 20)"). Every existing photo
// becomes its equipment's main photo, at position 0, with no copied_from and
// the same file.
func TestMigrateV20_ExistingPhotosBecomeTheMainOnes(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 19)
	now := time.Now()
	uploaded := time.Date(2026, 3, 4, 5, 6, 7, 0, time.UTC)
	mustExec(t, old, `INSERT INTO equipments (id, name, description, created_at, updated_at) VALUES (1, 'Sailboat', '', ?, ?)`, now, now)
	mustExec(t, old, `INSERT INTO equipments (id, name, description, created_at, updated_at) VALUES (2, 'Car', '', ?, ?)`, now, now)
	photos := map[int]string{1: "files/equipments/1/photo/a.jpg", 2: "files/equipments/2/photo/b.png"}
	for id, rel := range photos {
		mustExec(t, old, `INSERT INTO equipment_photos (equipment_id, file_path, original_name, uploaded_at) VALUES (?, ?, ?, ?)`,
			id, rel, filepath.Base(rel), uploaded)
		writeFile(t, path, rel)
	}
	old.Close()

	database := migrateFromV12(t, path)

	if v, _, err := readSchemaVersion(database); err != nil || v != CurrentSchemaVersion {
		t.Fatalf("schema_version = %d (%v), want %d", v, err, CurrentSchemaVersion)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM equipment_photos`); n != 2 {
		t.Fatalf("equipment_photos has %d rows after the upgrade, want 2", n)
	}
	for id, rel := range photos {
		var filePath, originalName string
		var uploadedAt time.Time
		var position, isMain int
		var copiedFrom sql.NullString
		if err := database.QueryRow(
			`SELECT file_path, original_name, uploaded_at, position, is_main, copied_from FROM equipment_photos WHERE equipment_id = ?`, id,
		).Scan(&filePath, &originalName, &uploadedAt, &position, &isMain, &copiedFrom); err != nil {
			t.Fatalf("equipment %d: %v", id, err)
		}
		if filePath != rel || originalName != filepath.Base(rel) || !uploadedAt.Equal(uploaded) {
			t.Errorf("equipment %d = %q %q %v, want %q unchanged", id, filePath, originalName, uploadedAt, rel)
		}
		if position != 0 || isMain != 1 || copiedFrom.Valid {
			t.Errorf("equipment %d: position %d, is_main %d, copied_from %v; want 0, 1, null", id, position, isMain, copiedFrom)
		}
	}

	// Several photos per equipment, one main at most.
	mustExec(t, database, `INSERT INTO equipment_photos (equipment_id, file_path, original_name, position) VALUES (1, 'files/equipments/1/photo/c.jpg', 'c.jpg', 1)`)
	if _, err := database.Exec(`INSERT INTO equipment_photos (equipment_id, file_path, original_name, position, is_main) VALUES (1, 'files/equipments/1/photo/d.jpg', 'd.jpg', 2, 1)`); err == nil {
		t.Error("a second main photo for one equipment was accepted")
	}
	var uploadedAt time.Time
	if err := database.QueryRow(`SELECT uploaded_at FROM equipment_photos WHERE file_path = 'files/equipments/1/photo/c.jpg'`).Scan(&uploadedAt); err != nil || uploadedAt.IsZero() {
		t.Errorf("uploaded_at = %v (%v), want a default timestamp", uploadedAt, err)
	}
	if _, err := database.Exec(`INSERT INTO equipment_photos (equipment_id, file_path, original_name) VALUES (2, 'files/equipments/1/photo/a.jpg', 'a.jpg')`); err == nil {
		t.Error("a second row with the same file_path was accepted")
	}
}
