package tests

import (
	"net/http"
	"testing"
	"time"
)

// Issue #181: a task keeps its hours interval when its equipment's hour-meter
// is turned off. Edit task hides it and sends none; the update must then go
// through and keep the stored interval, so it applies again once the
// hour-meter is turned back on.
func TestTask_UpdateKeepsHoursIntervalHiddenWhileHourMeterIsOff(t *testing.T) {
	e, h, _ := newTestServer(t)
	eq := seedHourEquipment(t, h, 100, time.Hour)
	task := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/tasks", map[string]any{
		"equipment_id": eq, "name": "Oil change", "hours_interval": 100, "months_interval": 12,
	}), http.StatusCreated, "create task")

	expectJSON(t, send(t, e, http.MethodPut, "/api/equipments/"+itoa(eq), map[string]any{
		"name": "Engine", "tracks_hours": false,
	}), http.StatusOK, "turn the hour-meter off")

	// What Edit task sends: the months interval only.
	updated := expectJSON(t, send(t, e, http.MethodPut, taskPath(task["id"]), map[string]any{
		"equipment_id": eq, "name": "Engine oil change", "months_interval": 12,
	}), http.StatusOK, "rename with the hours interval hidden")
	if updated["name"] != "Engine oil change" || updated["hours_interval"] != float64(100) {
		t.Errorf("updated name = %v, hours_interval = %v; want the new name and the kept 100", updated["name"], updated["hours_interval"])
	}
	stored := expectJSON(t, send(t, e, http.MethodGet, taskPath(task["id"]), nil), http.StatusOK, "get task")
	if stored["hours_interval"] != float64(100) {
		t.Errorf("stored hours_interval = %v, want the kept 100", stored["hours_interval"])
	}

	// Sending an hours interval on such an equipment is still refused.
	expectJSON(t, send(t, e, http.MethodPut, taskPath(task["id"]), map[string]any{
		"equipment_id": eq, "name": "Engine oil change", "hours_interval": 100, "months_interval": 12,
	}), http.StatusBadRequest, "send an hours interval with the hour-meter off")
	// The kept hours interval does not count as the task's one interval.
	expectJSON(t, send(t, e, http.MethodPut, taskPath(task["id"]), map[string]any{
		"equipment_id": eq, "name": "Engine oil change",
	}), http.StatusBadRequest, "send no interval with the hour-meter off")
}
