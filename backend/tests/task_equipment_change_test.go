package tests

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

// Issue #85: a task cannot move to another equipment. Its interventions and
// their photos stay with the equipment they were done on, so an update that
// names another equipment is refused and nothing is stored.
func TestTask_UpdateRefusesAnotherEquipment(t *testing.T) {
	e, h, _ := newTestServer(t)
	eq := seedHourEquipment(t, h, 100, time.Hour)
	other := seedHourEquipment(t, h, 50, time.Hour)
	task := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/tasks", map[string]any{
		"equipment_id": eq, "name": "Oil change", "hours_interval": 100,
	}), http.StatusCreated, "create task")

	rec := send(t, e, http.MethodPut, taskPath(task["id"]), map[string]any{
		"equipment_id": other, "name": "Moved", "hours_interval": 100,
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("move to another equipment: got %d (%s), want 400", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "a task cannot move to another equipment") {
		t.Errorf("body = %s, want the refusal message", rec.Body.String())
	}
	stored := expectJSON(t, send(t, e, http.MethodGet, taskPath(task["id"]), nil), http.StatusOK, "get task")
	if stored["equipment_id"] != float64(eq) || stored["name"] != "Oil change" {
		t.Errorf("stored equipment_id = %v, name = %v; want unchanged %d and Oil change", stored["equipment_id"], stored["name"], eq)
	}

	expectJSON(t, send(t, e, http.MethodPut, taskPath(task["id"]), map[string]any{
		"equipment_id": eq, "name": "Renamed", "hours_interval": 100,
	}), http.StatusOK, "update on the same equipment")
}
