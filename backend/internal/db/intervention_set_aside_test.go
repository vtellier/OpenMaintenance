package db

import (
	"database/sql"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #315: logging an intervention dated on or after the day a task was
// set aside (`since`) ends the set-aside; an older one, entered to fill the
// history, leaves it (doc/data-model.md, "Set aside").

// setAsideTask seeds an equipment and a task set aside since 2026-06-15, and
// returns the task's id.
func setAsideTask(t *testing.T, database *sql.DB) int {
	t.Helper()
	now := time.Now()
	mustExec(t, database, `INSERT INTO equipments (id, name, description, created_at, updated_at) VALUES (1, 'Boat', '', ?, ?)`, now, now)
	mustExec(t, database, `INSERT INTO tasks (id, equipment_id, name, description, months_interval, created_at, updated_at) VALUES (1, 1, 'Hull', '', 12, ?, ?)`, now, now)
	mustExec(t, database, `UPDATE tasks SET aside_reason = 'part', aside_note = 'Propeller', aside_until = '2026-07-01', aside_since = '2026-06-15' WHERE id = 1`)
	return 1
}

// setAsideColumnsOf reads the set-aside columns of a task.
func setAsideColumnsOf(t *testing.T, database *sql.DB, id int) (reason, note, until, since sql.NullString) {
	t.Helper()
	err := database.QueryRow(
		`SELECT aside_reason, aside_note, aside_until, aside_since FROM tasks WHERE id = ?`, id,
	).Scan(&reason, &note, &until, &since)
	if err != nil {
		t.Fatalf("read the set-aside columns: %v", err)
	}
	return
}

func TestClearEndedSetAside(t *testing.T) {
	tests := []struct {
		name     string
		date     string
		onTask   bool // the intervention is logged for the task
		setAside bool // the task is seeded set aside
		wantKept bool // the set-aside columns still hold their values
	}{
		{"dated on the since day ends it", "2026-06-15", true, true, false},
		{"dated after the since day ends it", "2026-06-20", true, true, false},
		{"dated before the since day leaves it", "2026-06-01", true, true, true},
		{"no task: an exceptional intervention changes nothing", "2026-06-20", false, true, true},
		{"a task not set aside stays so", "2026-06-20", true, false, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			database := openTestDB(t)
			id := setAsideTask(t, database)
			if !tt.setAside {
				mustExec(t, database, `UPDATE tasks SET aside_reason = NULL, aside_note = NULL, aside_until = NULL, aside_since = NULL WHERE id = ?`, id)
			}
			var taskID *int
			if tt.onTask {
				taskID = &id
			}
			if err := clearEndedSetAside(database, &models.Intervention{TaskID: taskID, Date: tt.date}); err != nil {
				t.Fatalf("clearEndedSetAside: %v", err)
			}

			reason, note, until, since := setAsideColumnsOf(t, database, id)
			if tt.wantKept {
				if reason.String != "part" || note.String != "Propeller" || until.String != "2026-07-01" || since.String != "2026-06-15" {
					t.Errorf("columns = %q %q %q %q, want the set-aside kept", reason.String, note.String, until.String, since.String)
				}
			} else if reason.Valid || note.Valid || until.Valid || since.Valid {
				t.Errorf("columns = %q %q %q %q, want all NULL", reason.String, note.String, until.String, since.String)
			}
		})
	}
}
