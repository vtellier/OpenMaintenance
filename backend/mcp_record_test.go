package main

// The tools that record work and correct rows (#374, doc/mcp.md, "Changing"),
// over the library's client. Their level, two-space and log cases are in
// mcp_test.go and mcp_change_test.go.

import (
	"fmt"
	"net/http"
	"slices"
	"testing"
)

// task is a task as the API answers alice.
func (w *mcpWorld) task(t *testing.T, id int) map[string]any {
	t.Helper()
	return w.fromAPI(t, fmt.Sprintf("/api/tasks/%d", id)).(map[string]any)
}

// interventionsOfMySpace are the interventions of "my-space", as the API answers
// alice.
func (w *mcpWorld) interventionsOfMySpace(t *testing.T) []any {
	t.Helper()
	return w.fromAPI(t, "/api/spaces/my-space/interventions").([]any)
}

func TestMCPRecord_LogsADaysWorkAsTheAppWould(t *testing.T) {
	w := newMCPWorld(t)
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine", "tracks_hours": true, "hours": 100})
	oil := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Oil", "equipment_id": engine, "hours_interval": 100})
	cartridge := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Cartridge", "equipment_id": engine, "kind": "expiry", "current_expiry_date": day(5)})
	w.ok(t, w.alice, http.MethodPut, fmt.Sprintf("/api/tasks/%d/set-aside", oil), args{"reason": "part"}, http.StatusOK)
	session := w.writer(t)

	out := answer(t, session, "log_interventions", args{"space": "my-space", "interventions": []any{
		args{"task_id": oil, "date": day(0), "hours_at": 130, "location": "Marina", "performed_by": "Me", "comments": "5 L"},
		args{"task_id": cartridge, "date": day(0), "expiry_date": day(700)},
		args{"equipment_id": engine, "exceptional_label": "Cleaned", "date": day(0)},
	}})

	logged := out["interventions"].([]any)
	if len(logged) != 3 || logged[0].(map[string]any)["comments"] != "5 L" || logged[2].(map[string]any)["exceptional_label"] != "Cleaned" {
		t.Fatalf("interventions = %v", logged)
	}
	if _, ok := out["undo"]; ok {
		t.Errorf("an agent cannot undo, yet the answer holds the undo: %v", out)
	}
	if stored := w.interventionsOfMySpace(t); len(stored) != 3 {
		t.Errorf("stored: %v", stored)
	}
	if got := w.equipment(t, engine); got["hours"] != 130.0 {
		t.Errorf("the reading is not raised: %v", got["hours"])
	}
	if got := w.task(t, cartridge); got["current_expiry_date"] != nil {
		t.Errorf("the expiry date of the replaced part stays: %v", got)
	}
	if got := w.task(t, oil); got["set_aside"] != nil {
		t.Errorf("still set aside: %v", got)
	}
}

func TestMCPRecord_LogsAllOrNone(t *testing.T) {
	w := newMCPWorld(t)
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine", "tracks_hours": true, "hours": 100})
	oil := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Oil", "equipment_id": engine, "hours_interval": 100})
	session := w.writer(t)
	fine := args{"task_id": oil, "date": day(0), "hours_at": 500}

	for _, tt := range []struct {
		second args
		want   string
	}{
		{args{"task_id": 999999, "date": day(0)}, "interventions[1]: task not found. Nothing was stored."},
		{args{"equipment_id": engine, "date": day(0)}, "interventions[1]: exceptional_label is required for exceptional interventions. Nothing was stored."},
		{args{"task_id": oil, "date": "yesterday"}, "interventions[1]: date must be a YYYY-MM-DD date. Nothing was stored."},
		{args{"task_id": oil, "date": day(3)}, "interventions[1]: intervention date cannot be in the future. Nothing was stored."},
		{args{"task_id": oil, "date": day(0), "hours_at": -1}, "interventions[1]: Hours cannot be negative. Nothing was stored."},
		// Recording a replacement is for the app, whatever else the job says.
		{args{"equipment_id": engine, "exceptional_label": "New meter", "date": day(0), "hours_at": 100, "meter_start": 0},
			"interventions[1]: an hour-meter replacement is recorded or changed in the app, not by an agent. Nothing was stored."},
	} {
		got := refusalOf(t, session, "log_interventions", args{"space": "my-space", "interventions": []any{fine, tt.second}})
		if got != tt.want {
			t.Errorf("%v: %q, want %q", tt.second, got, tt.want)
		}
	}
	for _, list := range [][]any{{}, slices.Repeat([]any{fine}, 51)} {
		got := refusalOf(t, session, "log_interventions", args{"space": "my-space", "interventions": list})
		if got != "interventions must list 1 to 50 jobs" {
			t.Errorf("the size of the list: %q", got)
		}
	}
	// A single job is a list too: the schema takes no job on its own.
	refusalOf(t, session, "log_interventions", args{"space": "my-space", "task_id": oil, "date": day(0)})
	if stored := w.interventionsOfMySpace(t); len(stored) != 0 {
		t.Errorf("stored: %v", stored)
	}
	if got := w.equipment(t, engine); got["hours"] != 100.0 {
		t.Errorf("hours = %v", got["hours"])
	}
}
