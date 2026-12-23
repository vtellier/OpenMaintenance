package tests

import (
	"net/http"
	"testing"
)

// badNames are the ways a request can leave a name out: missing, empty, blank.
var badNames = map[string]map[string]any{
	"missing": {},
	"empty":   {"name": ""},
	"blank":   {"name": "  \t "},
}

// with copies base and adds extra to it.
func with(base, extra map[string]any) map[string]any {
	out := map[string]any{}
	for _, m := range []map[string]any{base, extra} {
		for k, v := range m {
			out[k] = v
		}
	}
	return out
}

// Issue #302: an equipment's name is required and trimmed
// (doc/data-model.md, "Equipment").
func TestEquipmentName_Required(t *testing.T) {
	const list = "/api/spaces/my-space/equipments"
	for name, body := range badNames {
		t.Run(name, func(t *testing.T) {
			e, _, _ := newTestServer(t)
			got := expectJSON(t, send(t, e, http.MethodPost, list, with(body, map[string]any{"description": "x"})),
				http.StatusBadRequest, "create")
			if got["error"] != "Name is required" {
				t.Errorf("create error = %v, want %q", got["error"], "Name is required")
			}
			if stored := decodeList(t, send(t, e, http.MethodGet, list, nil)); len(stored) != 0 {
				t.Errorf("equipments = %v, want none", stored)
			}

			created := expectJSON(t, send(t, e, http.MethodPost, list, map[string]any{"name": " Engine "}),
				http.StatusCreated, "create with a name")
			if created["name"] != "Engine" {
				t.Errorf("created name = %q, want it trimmed", created["name"])
			}
			path := "/api/equipments/" + itoa(int(created["id"].(float64)))
			// Turning the hour-meter on records a reading: a refused edit must not.
			got = expectJSON(t, send(t, e, http.MethodPut, path, with(body, map[string]any{"tracks_hours": true, "hours": 5})),
				http.StatusBadRequest, "edit")
			if got["error"] != "Name is required" {
				t.Errorf("edit error = %v, want %q", got["error"], "Name is required")
			}
			after := expectJSON(t, send(t, e, http.MethodGet, path, nil), http.StatusOK, "get")
			if after["name"] != "Engine" || after["tracks_hours"] != false || after["hours"] != nil {
				t.Errorf("a refused edit stored name %q, tracks_hours %v, hours %v", after["name"], after["tracks_hours"], after["hours"])
			}

			updated := expectJSON(t, send(t, e, http.MethodPut, path, map[string]any{"name": " Outboard "}),
				http.StatusOK, "edit with a name")
			if updated["name"] != "Outboard" {
				t.Errorf("updated name = %q, want it trimmed", updated["name"])
			}
		})
	}
}

// Issue #302: a task's name is required and trimmed
// (doc/data-model.md, "Task").
func TestTaskName_Required(t *testing.T) {
	const list = "/api/spaces/my-space/tasks"
	for name, body := range badNames {
		t.Run(name, func(t *testing.T) {
			e, h, _ := newTestServer(t)
			base := map[string]any{"equipment_id": seedEquipment(t, h), "months_interval": 12}

			got := expectJSON(t, send(t, e, http.MethodPost, list, with(base, body)), http.StatusBadRequest, "create")
			if got["error"] != "Name is required" {
				t.Errorf("create error = %v, want %q", got["error"], "Name is required")
			}
			if stored := decodeList(t, send(t, e, http.MethodGet, list, nil)); len(stored) != 0 {
				t.Errorf("tasks = %v, want none", stored)
			}

			created := createTaskJSON(t, e, with(base, map[string]any{"name": " Oil change "}))
			if created["name"] != "Oil change" {
				t.Errorf("created name = %q, want it trimmed", created["name"])
			}
			path := "/api/tasks/" + itoa(int(created["id"].(float64)))
			got = expectJSON(t, send(t, e, http.MethodPut, path, with(base, body)), http.StatusBadRequest, "edit")
			if got["error"] != "Name is required" {
				t.Errorf("edit error = %v, want %q", got["error"], "Name is required")
			}
			after := expectJSON(t, send(t, e, http.MethodGet, path, nil), http.StatusOK, "get")
			if after["name"] != "Oil change" {
				t.Errorf("a refused edit stored name %q", after["name"])
			}

			updated := expectJSON(t, send(t, e, http.MethodPut, path, with(base, map[string]any{"name": " Impeller "})),
				http.StatusOK, "edit with a name")
			if updated["name"] != "Impeller" {
				t.Errorf("updated name = %q, want it trimmed", updated["name"])
			}
		})
	}
}
