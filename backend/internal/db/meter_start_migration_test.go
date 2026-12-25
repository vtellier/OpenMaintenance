package db

import (
	"path/filepath"
	"testing"
	"time"
)

// Issue #118: schema v17 adds interventions.meter_start. No stored
// intervention becomes an hour-meter replacement, and a second open changes
// nothing.
func TestMigrateV17_NoInterventionBecomesAReplacement(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 16)
	now := time.Now()
	mustExec(t, old, `INSERT INTO equipments (id, name, description, tracks_hours, hours, created_at, updated_at) VALUES (1, 'Engine', '', 1, 1491, ?, ?)`, now, now)
	mustExec(t, old, `INSERT INTO interventions (id, equipment_id, exceptional_label, date, hours_at, created_at, updated_at) VALUES (1, 1, 'Repair', '2013-06-10', 1380, ?, ?)`, now, now)
	old.Close()

	first := migrateFromV12(t, path)
	if n := countRows(t, first, `SELECT COUNT(*) FROM interventions WHERE meter_start IS NULL AND hours_at = 1380`); n != 1 {
		t.Fatalf("%d interventions kept with no meter_start, want 1", n)
	}
	mustExec(t, first, `UPDATE interventions SET meter_start = 0.5 WHERE id = 1`)
	first.Close()

	second := migrateFromV12(t, path)
	if v, _, err := readSchemaVersion(second); err != nil || v != CurrentSchemaVersion {
		t.Fatalf("schema_version = %d (%v), want %d", v, err, CurrentSchemaVersion)
	}
	if n := countRows(t, second, `SELECT COUNT(*) FROM interventions WHERE meter_start = 0.5`); n != 1 {
		t.Error("the second open lost a meter_start")
	}
}
