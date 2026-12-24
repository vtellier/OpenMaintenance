package tests

import (
	"net/http"
	"testing"

	"github.com/labstack/echo/v4"
)

// Issue #315 (slice 3): logging ends a set-aside. An intervention dated on
// or after the day the task was set aside (`since`) brings the task back; an
// older one, entered to fill the history or to give the task its starting
// point, does not (doc/data-model.md, "Set aside"; ADR 0014). Deleting the
// intervention later does not set the task aside again. On a decommissioned
// equipment, where interventions can still be logged at any date, the same
// rule applies: what nothing ended comes back with the equipment.

// logIntervention posts an intervention on the task and answers it.
func logIntervention(t *testing.T, e *echo.Echo, taskID int, date string) map[string]any {
	t.Helper()
	return expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/interventions", map[string]any{
		"task_id": taskID, "date": date,
	}), http.StatusCreated, "log intervention")
}

// Issue #315: an intervention dated on or after `since` ends the set-aside,
// the boundary day included; an older one leaves it stored and answered.
func TestSetAside_LoggingEndsIt(t *testing.T) {
	tests := []struct {
		name      string
		date      string
		wantAside bool
	}{
		{"dated on the since day", day(-2), false},
		{"dated after the since day", day(0), false},
		{"dated before the since day", day(-3), true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			e, h, _, taskID := asideServer(t)
			expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(taskID)+"/set-aside?today="+day(0), map[string]any{
				"reason": "part", "note": "Propeller", "since": day(-2),
			}), http.StatusOK, "set aside")

			logIntervention(t, e, taskID, tt.date)

			task := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil), http.StatusOK, "read")
			sa := setAsideOf(task)
			if tt.wantAside && sa == nil {
				t.Errorf("set_aside = nil, want the stored one kept (intervention of %s, since %s)", tt.date, day(-2))
			}
			if !tt.wantAside && sa != nil {
				t.Errorf("set_aside = %v, want none (intervention of %s ends it)", sa, tt.date)
			}

			reason, note, until, since := asideColumns(t, h, taskID)
			if tt.wantAside {
				if reason.String != "part" || note.String != "Propeller" || since.String != day(-2) {
					t.Errorf("columns = %q %q %q %q, want the set-aside kept", reason.String, note.String, until.String, since.String)
				}
			} else if reason.Valid || note.Valid || until.Valid || since.Valid {
				t.Errorf("columns = %q %q %q %q, want all NULL once the work is logged", reason.String, note.String, until.String, since.String)
			}
		})
	}
}

// Issue #315: deleting the intervention that ended the set-aside does not
// set the task aside again; only undoing a batch does (slice 4's route).
func TestSetAside_DeletingTheInterventionDoesNotBringItBack(t *testing.T) {
	e, h, _, taskID := asideServer(t)
	expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(taskID)+"/set-aside?today="+day(0), map[string]any{
		"reason": "professional", "note": "Rigger", "since": day(-2),
	}), http.StatusOK, "set aside")

	inv := logIntervention(t, e, taskID, day(0))
	invID := int(inv["id"].(float64))

	rec := send(t, e, http.MethodDelete, "/api/interventions/"+itoa(invID), nil)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("delete: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	task := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil), http.StatusOK, "read")
	if sa := setAsideOf(task); sa != nil {
		t.Errorf("set_aside = %v after deleting the intervention, want none", sa)
	}
	reason, note, until, since := asideColumns(t, h, taskID)
	if reason.Valid || note.Valid || until.Valid || since.Valid {
		t.Errorf("columns = %q %q %q %q, want all NULL", reason.String, note.String, until.String, since.String)
	}
}

// Issue #315: editing past work does not end a set-aside: only logging an
// intervention dated on or after `since` does (doc/data-model.md, "Set
// aside"). An edit that keeps the intervention before `since` leaves the
// stored set-aside alone.
func TestSetAside_EditingPastWorkEndsNothing(t *testing.T) {
	e, h, _, taskID := asideServer(t)
	expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(taskID)+"/set-aside?today="+day(0), map[string]any{
		"reason": "part", "since": day(-2),
	}), http.StatusOK, "set aside")

	inv := logIntervention(t, e, taskID, day(-3))
	invID := int(inv["id"].(float64))

	expectJSON(t, send(t, e, http.MethodPut, "/api/interventions/"+itoa(invID), map[string]any{
		"task_id": taskID, "date": day(-3), "comments": "Backfilled from the log book",
	}), http.StatusOK, "edit the backfilled intervention")

	task := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil), http.StatusOK, "read")
	if sa := setAsideOf(task); sa == nil || sa["reason"] != "part" || sa["since"] != day(-2) {
		t.Errorf("set_aside = %v, want the stored one kept", sa)
	}
	reason, _, _, since := asideColumns(t, h, taskID)
	if reason.String != "part" || since.String != day(-2) {
		t.Errorf("columns = %q, %q, want the set-aside kept stored", reason.String, since.String)
	}
}

// Issue #315: an exceptional intervention, on the same equipment, ends no
// task's set-aside: it is not logged for a task.
func TestSetAside_ExceptionalInterventionEndsNothing(t *testing.T) {
	e, _, eqID, taskID := asideServer(t)
	expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(taskID)+"/set-aside?today="+day(0), map[string]any{
		"reason": "moment", "since": day(-2),
	}), http.StatusOK, "set aside")

	expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/interventions", map[string]any{
		"equipment_id": eqID, "exceptional_label": "Fix the leak", "date": day(0),
	}), http.StatusCreated, "log exceptional intervention")

	task := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil), http.StatusOK, "read")
	if sa := setAsideOf(task); sa == nil || sa["reason"] != "moment" {
		t.Errorf("set_aside = %v, want the stored moment kept", sa)
	}
}

// Issue #315: on a decommissioned equipment, interventions can still be
// logged at any date (ADR 0003), and the same ending rule applies. Work
// logged on or after `since` ends the set-aside, so it does not come back
// with the equipment; an older one, backfilled, leaves it stored, and it
// comes back when the equipment does.
func TestSetAside_LoggingOnDecommissionedEquipment(t *testing.T) {
	decommission := func(t *testing.T, e *echo.Echo, eqID int) {
		t.Helper()
		expectJSON(t, send(t, e, http.MethodPut, "/api/equipments/"+itoa(eqID), map[string]any{
			"name": "Boat", "decommissioned_at": day(-1),
		}), http.StatusOK, "decommission")
	}
	backInService := func(t *testing.T, e *echo.Echo, eqID int) {
		t.Helper()
		expectJSON(t, send(t, e, http.MethodPut, "/api/equipments/"+itoa(eqID), map[string]any{
			"name": "Boat",
		}), http.StatusOK, "back in service")
	}

	t.Run("work logged on or after since ends it, and it does not come back", func(t *testing.T) {
		e, h, eqID, taskID := asideServer(t)
		expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(taskID)+"/set-aside?today="+day(0), map[string]any{
			"reason": "part", "since": day(-2),
		}), http.StatusOK, "set aside")
		decommission(t, e, eqID)

		logIntervention(t, e, taskID, day(0))

		reason, _, _, since := asideColumns(t, h, taskID)
		if reason.Valid || since.Valid {
			t.Errorf("columns = %q, %q, want all NULL once the work is logged", reason.String, since.String)
		}
		backInService(t, e, eqID)
		task := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil), http.StatusOK, "read")
		if sa := setAsideOf(task); sa != nil {
			t.Errorf("set_aside = %v back in service, want none: the work ended it", sa)
		}
	})

	t.Run("an older backfilled intervention leaves it, and it comes back with the equipment", func(t *testing.T) {
		e, h, eqID, taskID := asideServer(t)
		expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(taskID)+"/set-aside?today="+day(0), map[string]any{
			"reason": "part", "since": day(-2),
		}), http.StatusOK, "set aside")
		decommission(t, e, eqID)

		logIntervention(t, e, taskID, day(-3))

		reason, _, _, since := asideColumns(t, h, taskID)
		if reason.String != "part" || since.String != day(-2) {
			t.Errorf("columns = %q, %q, want the set-aside kept stored", reason.String, since.String)
		}
		task := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil), http.StatusOK, "read while decommissioned")
		if sa := setAsideOf(task); sa != nil {
			t.Errorf("set_aside = %v while decommissioned, want none returned", sa)
		}
		backInService(t, e, eqID)
		task = expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil), http.StatusOK, "read back in service")
		if sa := setAsideOf(task); sa == nil || sa["reason"] != "part" || sa["since"] != day(-2) {
			t.Errorf("set_aside = %v back in service, want the stored one back", sa)
		}
	})
}
