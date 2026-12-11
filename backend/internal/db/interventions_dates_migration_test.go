package db

import (
	"database/sql"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// dateOfIntervention reads the stored date of an intervention as text.
func dateOfIntervention(t *testing.T, database *sql.DB, id int) string {
	t.Helper()
	var d string
	if err := database.QueryRow(`SELECT date FROM interventions WHERE id = ?`, id).Scan(&d); err != nil {
		t.Fatalf("read date of intervention %d: %v", id, err)
	}
	return d
}

// Issue #72: schema v14 stores an intervention's date as a plain YYYY-MM-DD
// date. The old timestamp is the browser's local midnight of the picked day,
// and the upgrade rounds it to the nearest UTC midnight (doc/data-model.md,
// "Upgrade (schema 14)").
func TestMigrateV14_InterventionTimestampsBecomeTheDatePicked(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 13)
	now := time.Now()
	mustExec(t, old, `INSERT INTO equipments (id, name, description, created_at, updated_at) VALUES (1, 'Sailboat', '', ?, ?)`, now, now)
	mustExec(t, old, `INSERT INTO tasks (id, equipment_id, name, description, created_at, updated_at) VALUES (1, 1, 'Hull', '', ?, ?)`, now, now)

	cases := []struct {
		id     int
		stored string
		want   string
		what   string
	}{
		{1, "2026-06-24 22:00:00+00:00", "2026-06-25", "picked 25 June in UTC+2"},
		{2, "2026-06-25 05:00:00+00:00", "2026-06-25", "picked 25 June in UTC-5"},
		{3, "2026-06-25 00:00:00+00:00", "2026-06-25", "picked 25 June in UTC"},
		// Accepted limit (doc/data-model.md): local midnight in UTC+12 is
		// 12:00Z the day before, the same instant as the noon-UTC rows below,
		// so it keeps the day before the one picked.
		{4, "2026-06-24 12:00:00+00:00", "2026-06-24", "picked 25 June in UTC+12: one day early, accepted"},
		{5, "2026-06-25 11:00:00+00:00", "2026-06-25", "picked 25 June in UTC-11"},
		{6, "2026-06-24 22:00:00.123456789+00:00", "2026-06-25", "fractional seconds"},
		{7, "2026-06-25 14:00:00+00:00", "2026-06-26", "not at local midnight: rounds to the nearest UTC midnight"},
		// The same instant as row 1, written the way the Go driver writes a
		// time.Time in a UTC+2 location.
		{8, "2026-06-25 00:00:00+02:00", "2026-06-25", "written with a UTC+2 offset"},
		// Older versions and an import stored dates at noon UTC, and the old
		// UI showed their UTC date: 331 of the 357 interventions of the
		// maintainer's real data. They keep their own UTC date.
		{9, "2023-09-13 12:00:00+00:00", "2023-09-13", "stored at noon UTC: keeps its UTC date"},
	}
	for _, c := range cases {
		mustExec(t, old, `INSERT INTO interventions (id, task_id, equipment_id, date, hours_at, created_at, updated_at) VALUES (?, 1, 1, ?, ?, ?, ?)`,
			c.id, c.stored, float64(c.id)*10, now, now)
	}
	mustExec(t, old, `INSERT INTO intervention_files (intervention_id, file_path, original_name) VALUES (1, 'files/p1.jpg', 'p1.jpg'), (3, 'files/p3.jpg', 'p3.jpg')`)
	for _, name := range []string{"p1.jpg", "p3.jpg"} {
		if err := os.MkdirAll(filepath.Join(filepath.Dir(path), "files"), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(filepath.Dir(path), "files", name), []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	// Deleting the last row leaves the AUTOINCREMENT sequence ahead of the
	// highest id.
	mustExec(t, old, `INSERT INTO interventions (id, task_id, equipment_id, date, created_at, updated_at) VALUES (10, 1, 1, '2026-06-25 00:00:00+00:00', ?, ?)`, now, now)
	mustExec(t, old, `DELETE FROM interventions WHERE id = 10`)
	old.Close()

	database := migrateFromV12(t, path)

	if v, _, err := readSchemaVersion(database); err != nil || v != CurrentSchemaVersion {
		t.Fatalf("schema_version = %d (%v), want %d", v, err, CurrentSchemaVersion)
	}
	for _, c := range cases {
		if got := dateOfIntervention(t, database, c.id); got != c.want {
			t.Errorf("intervention %d (%s, stored %s): date = %q, want %q", c.id, c.what, c.stored, got, c.want)
		}
	}

	// Everything but the date type survives.
	for _, c := range cases {
		var taskID, equipmentID int
		var hoursAt float64
		if err := database.QueryRow(`SELECT task_id, equipment_id, hours_at FROM interventions WHERE id = ?`, c.id).Scan(&taskID, &equipmentID, &hoursAt); err != nil {
			t.Fatalf("intervention %d: %v", c.id, err)
		}
		if taskID != 1 || equipmentID != 1 || hoursAt != float64(c.id)*10 {
			t.Errorf("intervention %d: task %d, equipment %d, hours_at %v, want 1, 1, %v", c.id, taskID, equipmentID, hoursAt, float64(c.id)*10)
		}
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM interventions`); n != len(cases) {
		t.Errorf("interventions = %d, want %d", n, len(cases))
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM intervention_files`); n != 2 {
		t.Errorf("intervention photos = %d, want 2", n)
	}
	mustExec(t, database, `INSERT INTO interventions (task_id, equipment_id, date, created_at, updated_at) VALUES (1, 1, '2026-06-26', ?, ?)`, now, now)
	if got := countRows(t, database, `SELECT MAX(id) FROM interventions`); got != 11 {
		t.Errorf("next intervention id = %d, want 11 (the sequence is kept)", got)
	}
}

func TestMigrateV14_CreatesADateTextColumn(t *testing.T) {
	database, err := InitDB(filepath.Join(t.TempDir(), "maintenance.db"), "test", BackupConfig{})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	defer database.Close()

	var typ string
	var notNull int
	if err := database.QueryRow(`SELECT type, "notnull" FROM pragma_table_info('interventions') WHERE name = 'date'`).Scan(&typ, &notNull); err != nil {
		t.Fatalf("column type: %v", err)
	}
	if typ != "TEXT" || notNull != 1 {
		t.Errorf("interventions.date is %s (not null: %d), want TEXT NOT NULL", typ, notNull)
	}
}

func TestMigrateV14_SecondOpenChangesNothing(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 13)
	now := time.Now()
	mustExec(t, old, `INSERT INTO equipments (id, name, description, created_at, updated_at) VALUES (1, 'Sailboat', '', ?, ?)`, now, now)
	mustExec(t, old, `INSERT INTO interventions (id, equipment_id, exceptional_label, date, created_at, updated_at) VALUES (1, 1, 'Repair', '2026-06-24 22:00:00+00:00', ?, ?)`, now, now)
	old.Close()

	first := migrateFromV12(t, path)
	first.Close()
	second := migrateFromV12(t, path)

	if got := dateOfIntervention(t, second, 1); got != "2026-06-25" {
		t.Errorf("date after a second open = %q, want 2026-06-25", got)
	}
}

// The other calendar dates were already YYYY-MM-DD text: they are not touched,
// except that a value longer than ten characters is cut to its first ten.
func TestMigrateV14_ShortDatesAreNotTouched(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 13)
	now := time.Now()
	mustExec(t, old, `INSERT INTO equipments (id, name, description, commissioned_at, decommissioned_at, created_at, updated_at) VALUES
		(1, 'Sailboat', '', '2020-03-04', '2025-01-02', ?, ?),
		(2, 'Car', '', '2020-03-04T00:00:00Z', '2025-01-02T10:00:00Z', ?, ?),
		(3, 'Bike', '', NULL, NULL, ?, ?)`, now, now, now, now, now, now)
	mustExec(t, old, `INSERT INTO tasks (id, equipment_id, name, description, kind, current_expiry_date, created_at, updated_at) VALUES
		(1, 1, 'Flare', '', 'expiry', '2027-05-06', ?, ?),
		(2, 1, 'Fire extinguisher', '', 'expiry', '2027-05-06T00:00:00Z', ?, ?)`, now, now, now, now)
	mustExec(t, old, `INSERT INTO interventions (id, task_id, equipment_id, date, expiry_date, created_at, updated_at) VALUES
		(1, 1, 1, '2026-06-24 22:00:00+00:00', '2028-01-31', ?, ?),
		(2, 2, 1, '2026-06-24 22:00:00+00:00', '2028-01-31T00:00:00Z', ?, ?)`, now, now, now, now)
	old.Close()

	database := migrateFromV12(t, path)

	text := func(query string, args ...any) string {
		t.Helper()
		var s sql.NullString
		if err := database.QueryRow(query, args...).Scan(&s); err != nil {
			t.Fatalf("%s: %v", query, err)
		}
		return s.String
	}
	for _, c := range []struct{ query, want string }{
		{`SELECT commissioned_at FROM equipments WHERE id = 1`, "2020-03-04"},
		{`SELECT decommissioned_at FROM equipments WHERE id = 1`, "2025-01-02"},
		{`SELECT commissioned_at FROM equipments WHERE id = 2`, "2020-03-04"},
		{`SELECT decommissioned_at FROM equipments WHERE id = 2`, "2025-01-02"},
		{`SELECT COALESCE(commissioned_at, 'none') FROM equipments WHERE id = 3`, "none"},
		{`SELECT current_expiry_date FROM tasks WHERE id = 1`, "2027-05-06"},
		{`SELECT current_expiry_date FROM tasks WHERE id = 2`, "2027-05-06"},
		{`SELECT expiry_date FROM interventions WHERE id = 1`, "2028-01-31"},
		{`SELECT expiry_date FROM interventions WHERE id = 2`, "2028-01-31"},
	} {
		if got := text(c.query); got != c.want {
			t.Errorf("%s = %q, want %q", c.query, got, c.want)
		}
	}
}
