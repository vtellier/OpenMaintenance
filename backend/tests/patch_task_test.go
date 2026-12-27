package tests

import (
	"net/http"
	"testing"
)

// Issue #374: PATCH /api/tasks/{id} changes the fields it is sent, by the
// rules of PUT (doc/data-model.md, "Changing some fields").

func TestPatchTask_ChangesOnlyWhatItSends(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	add := func(path string, body map[string]any) int {
		t.Helper()
		return int(decode[map[string]any](t, send(t, e, http.MethodPost, path, body), http.StatusCreated)["id"].(float64))
	}
	eq := add("/api/spaces/my-space/equipments", map[string]any{"name": "Engine", "tracks_hours": true, "hours": 40})
	oil := add("/api/spaces/my-space/tasks", map[string]any{
		"equipment_id": eq, "name": "Oil", "description": "p. 12", "months_interval": 12, "hours_interval": 100,
	})
	cartridge := add("/api/spaces/my-space/tasks", map[string]any{
		"equipment_id": eq, "name": "Cartridge", "kind": "expiry", "current_expiry_date": day(10),
	})
	decode[map[string]any](t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(oil)+"/set-aside", map[string]any{"reason": "part"}), http.StatusOK)

	get := func(id int) map[string]any {
		t.Helper()
		return decode[map[string]any](t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(id), nil), http.StatusOK)
	}
	patch := func(id int, changes map[string]any) map[string]any {
		t.Helper()
		return decode[map[string]any](t, send(t, e, http.MethodPatch, "/api/tasks/"+itoa(id), changes), http.StatusOK)
	}
	refused := func(id int, changes map[string]any, code int, reason string) {
		t.Helper()
		before := get(oil)
		rec := send(t, e, http.MethodPatch, "/api/tasks/"+itoa(id), changes)
		if rec.Code != code || errorOf(t, rec) != reason {
			t.Errorf("%v: %d %s, want %d %q", changes, rec.Code, rec.Body.String(), code, reason)
		}
		if after := get(oil); after["updated_at"] != before["updated_at"] {
			t.Errorf("%v: the task changed", changes)
		}
	}

	got := patch(oil, map[string]any{"name": " Oil and filter "})
	if got["name"] != "Oil and filter" || got["description"] != "p. 12" || got["months_interval"] != 12.0 || got["hours_interval"] != 100.0 || got["set_aside"] == nil || got["due_status"] == "" {
		t.Errorf("renamed: %v", got)
	}
	got = patch(oil, map[string]any{"description": "", "months_interval": nil})
	if got["description"] != "" || got["months_interval"] != nil || got["hours_interval"] != 100.0 {
		t.Errorf("cleared: %v", got)
	}
	refused(oil, map[string]any{"hours_interval": nil}, http.StatusBadRequest, "at least one of hours_interval or months_interval must be set")
	refused(oil, map[string]any{"name": ""}, http.StatusBadRequest, "Name is required")
	refused(oil, map[string]any{"kind": "expiry"}, http.StatusBadRequest, "the task kind cannot be changed")
	refused(oil, map[string]any{"months_interval": 0}, http.StatusBadRequest, "months_interval must be at least 1")
	other := add("/api/spaces/my-space/equipments", map[string]any{"name": "Winch", "tracks_hours": true})
	refused(oil, map[string]any{"equipment_id": other}, http.StatusBadRequest, "a task cannot move to another equipment")
	refused(999999, map[string]any{"name": "x"}, http.StatusNotFound, "Task not found")

	if got := patch(cartridge, map[string]any{"description": "Orange"}); got["current_expiry_date"] != day(10) {
		t.Errorf("expiry date kept: %v", got)
	}
	// The user's own today counts.
	got = decode[map[string]any](t, send(t, e, http.MethodPatch, "/api/tasks/"+itoa(cartridge)+"?today="+day(1), map[string]any{}), http.StatusOK)
	if got["due_in_days"] != 9.0 {
		t.Errorf("today: %v", got)
	}
	if got := patch(cartridge, map[string]any{"current_expiry_date": ""}); got["current_expiry_date"] != nil || got["description"] != "Orange" {
		t.Errorf("expiry date cleared: %v", got)
	}

	// With the hour-meter off, the hidden hours interval is kept, and nothing
	// sent for it is dropped silently.
	patch(oil, map[string]any{"months_interval": 6})
	decode[map[string]any](t, send(t, e, http.MethodPatch, "/api/equipments/"+itoa(eq), map[string]any{"tracks_hours": false}), http.StatusOK)
	got = patch(oil, map[string]any{"name": "Oil"})
	if got["hours_interval"] != 100.0 || got["months_interval"] != 6.0 {
		t.Errorf("hidden interval: %v", got)
	}
	const hidden = "hours_interval cannot be changed while the equipment does not track hours"
	refused(oil, map[string]any{"hours_interval": nil}, http.StatusBadRequest, hidden)
	refused(oil, map[string]any{"hours_interval": 50}, http.StatusBadRequest, hidden)
	// The kept one is not the one interval a task needs.
	refused(oil, map[string]any{"months_interval": nil}, http.StatusBadRequest, "at least one of hours_interval or months_interval must be set")
}
