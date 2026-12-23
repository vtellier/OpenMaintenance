package tests

import (
	"net/http"
	"testing"
)

// Issue #302: an intervention has a task_id or an exceptional_label, never
// both (doc/data-model.md, "Intervention").
func TestIntervention_TaskAndLabelAreExclusive(t *testing.T) {
	const reason = "exceptional_label is only for exceptional interventions"
	const list = "/api/spaces/my-space/interventions"

	e, h, _ := newTestServer(t)
	eq := seedEquipment(t, h)
	task := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Oil change", "months_interval": 12})
	both := map[string]any{"task_id": task["id"], "exceptional_label": "Repair", "date": "2020-01-02"}

	got := expectJSON(t, send(t, e, http.MethodPost, list, both), http.StatusBadRequest, "log with both")
	if got["error"] != reason {
		t.Errorf("create error = %v, want %q", got["error"], reason)
	}
	if stored := decodeList(t, send(t, e, http.MethodGet, list, nil)); len(stored) != 0 {
		t.Errorf("interventions = %v, want none", stored)
	}

	created := expectJSON(t, send(t, e, http.MethodPost, list,
		map[string]any{"task_id": task["id"], "date": "2020-01-01"}), http.StatusCreated, "log")
	path := "/api/interventions/" + itoa(int(created["id"].(float64)))
	got = expectJSON(t, send(t, e, http.MethodPut, path, both), http.StatusBadRequest, "edit with both")
	if got["error"] != reason {
		t.Errorf("update error = %v, want %q", got["error"], reason)
	}
	after := expectJSON(t, send(t, e, http.MethodGet, path, nil), http.StatusOK, "get")
	if after["date"] != "2020-01-01" || after["exceptional_label"] != nil {
		t.Errorf("a refused edit stored date %v, exceptional_label %v", after["date"], after["exceptional_label"])
	}
}

// Issue #302: an empty exceptional_label next to a task_id is none.
func TestIntervention_EmptyLabelWithTaskIsNone(t *testing.T) {
	e, h, _ := newTestServer(t)
	eq := seedEquipment(t, h)
	task := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Oil change", "months_interval": 12})
	body := map[string]any{"task_id": task["id"], "exceptional_label": "", "date": "2020-01-01"}

	created := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/interventions", body),
		http.StatusCreated, "log")
	path := "/api/interventions/" + itoa(int(created["id"].(float64)))
	updated := expectJSON(t, send(t, e, http.MethodPut, path, body), http.StatusOK, "edit")
	stored := expectJSON(t, send(t, e, http.MethodGet, path, nil), http.StatusOK, "get")

	for what, got := range map[string]map[string]any{"create": created, "update": updated, "get": stored} {
		if v, ok := got["exceptional_label"]; ok {
			t.Errorf("%s: exceptional_label = %q, want none", what, v)
		}
	}
}
