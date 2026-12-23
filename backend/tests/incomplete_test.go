package tests

import (
	"encoding/json"
	"net/http"
	"slices"
	"testing"
)

// Issue #103: `missing` names what an incomplete task or equipment lacks
// ("Incomplete" in doc/data-model.md, ADR 0010).

// missingOf is the missing of an answer, nil when absent.
func missingOf(t *testing.T, answer map[string]any) []string {
	t.Helper()
	raw, present := answer["missing"]
	if !present {
		return nil
	}
	var codes []string
	for _, code := range raw.([]any) {
		codes = append(codes, code.(string))
	}
	return codes
}

// Issue #103: an equipment that tracks hours can be created with no reading.
// It says so in every answer until the reading comes, and so do its tasks.
func TestIncomplete_EquipmentWithNoReading(t *testing.T) {
	e, _, _ := newTestServer(t)
	created := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/equipments", map[string]any{
		"name": "Outboard", "tracks_hours": true,
	}), http.StatusCreated, "create")
	path := "/api/equipments/" + itoa(int(created["id"].(float64)))
	task := createTaskJSON(t, e, map[string]any{"equipment_id": created["id"], "name": "Gearbox oil", "hours_interval": 100, "months_interval": 12})
	taskPath := "/api/tasks/" + itoa(int(task["id"].(float64)))

	check := func(when string, wantEquipment, wantTask []string, wantStatus string) {
		t.Helper()
		var list []map[string]any
		if err := json.Unmarshal(send(t, e, http.MethodGet, "/api/spaces/my-space/equipments", nil).Body.Bytes(), &list); err != nil || len(list) != 1 {
			t.Fatalf("%s: list: %v, %d rows", when, err, len(list))
		}
		one := expectJSON(t, send(t, e, http.MethodGet, path, nil), http.StatusOK, "get")
		for name, got := range map[string]map[string]any{"list": list[0], "get": one} {
			if codes := missingOf(t, got); !slices.Equal(codes, wantEquipment) {
				t.Errorf("%s: %s: equipment missing = %v, want %v", when, name, codes, wantEquipment)
			}
			if got["name"] != "Outboard" || got["space"] != "my-space" {
				t.Errorf("%s: %s lost its stored fields: %v", when, name, got)
			}
		}
		read := expectJSON(t, send(t, e, http.MethodGet, taskPath, nil), http.StatusOK, "get task")
		if codes := missingOf(t, read); !slices.Equal(codes, wantTask) || read["due_status"] != wantStatus {
			t.Errorf("%s: task due_status = %v, missing = %v, want %s, %v", when, read["due_status"], codes, wantStatus, wantTask)
		}
	}

	if codes := missingOf(t, created); !slices.Equal(codes, []string{"hours_reading"}) {
		t.Errorf("the create answer: missing = %v, want [hours_reading]", codes)
	}
	if created["hours"] != nil {
		t.Errorf("hours = %v, want null: the app invents no reading", created["hours"])
	}
	check("no reading, no date", []string{"hours_reading"}, []string{"date_baseline", "hours_reading"}, "incomplete")

	// Decommissioned: nothing is left to fill in.
	expectJSON(t, send(t, e, http.MethodPut, path, map[string]any{"name": "Outboard", "tracks_hours": true, "decommissioned_at": "2026-01-10"}), http.StatusOK, "decommission")
	one := expectJSON(t, send(t, e, http.MethodGet, path, nil), http.StatusOK, "get")
	read := expectJSON(t, send(t, e, http.MethodGet, taskPath, nil), http.StatusOK, "get task")
	if a, b := missingOf(t, one), missingOf(t, read); a != nil || b != nil || read["due_status"] != nil {
		t.Errorf("decommissioned: equipment missing = %v, task missing = %v, due_status = %v, want none", a, b, read["due_status"])
	}

	// Back in service with a commissioning date, then a reading of 0, which is
	// a reading like any other.
	expectJSON(t, send(t, e, http.MethodPut, path, map[string]any{"name": "Outboard", "tracks_hours": true, "commissioned_at": commissionedToday()}), http.StatusOK, "back")
	check("a date, no reading", []string{"hours_reading"}, []string{"hours_reading"}, "incomplete")
	expectJSON(t, send(t, e, http.MethodPut, path+"/hours", map[string]any{"hours": 0}), http.StatusOK, "hours")
	check("both", nil, nil, "ok")
}
