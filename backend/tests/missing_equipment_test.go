package tests

import (
	"net/http"
	"testing"
	"time"
)

// Issue #239: a task or an exceptional intervention could name an equipment
// that does not exist, unless the task had an hours interval. It is refused
// with a 400 "equipment not found", like a missing group or task, and nothing
// is stored.

const missingEquipment = 9999

func assertEquipmentNotFound(t *testing.T, code int, body string) {
	t.Helper()
	if code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d (%s)", code, body)
	}
	if want := `{"error":"equipment not found"}`; body != want+"\n" && body != want {
		t.Errorf("body = %q, want %s", body, want)
	}
}

func TestCreateTask_MissingEquipment_Is400AndStoresNothing(t *testing.T) {
	cases := []struct {
		name string
		body map[string]any
	}{
		{"a months interval", map[string]any{"months_interval": 12}},
		{"an hours interval", map[string]any{"hours_interval": 100}},
		{"an expiry task", map[string]any{"kind": "expiry", "current_expiry_date": day(30)}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			e, _, _ := newTestServer(t)
			body := map[string]any{"equipment_id": missingEquipment, "name": "Task"}
			for k, v := range tc.body {
				body[k] = v
			}

			rec := send(t, e, http.MethodPost, "/api/tasks", body)
			assertEquipmentNotFound(t, rec.Code, rec.Body.String())

			list := send(t, e, http.MethodGet, "/api/tasks", nil)
			if got := list.Body.String(); got != "[]\n" {
				t.Errorf("tasks after the refused create = %s, want none", got)
			}
		})
	}
}

func TestUpdateTask_MissingEquipment_Is400AndChangesNothing(t *testing.T) {
	cases := []struct {
		name string
		body map[string]any
	}{
		{"a months interval", map[string]any{"months_interval": 12}},
		{"an hours interval", map[string]any{"hours_interval": 100}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			e, h, _ := newTestServer(t)
			eq := seedHourEquipment(t, h, 100, time.Hour)
			task := expectJSON(t, send(t, e, http.MethodPost, "/api/tasks", map[string]any{
				"equipment_id": eq, "name": "Task", "months_interval": 6,
			}), http.StatusCreated, "create task")
			body := map[string]any{"equipment_id": missingEquipment, "name": "Moved"}
			for k, v := range tc.body {
				body[k] = v
			}

			rec := send(t, e, http.MethodPut, taskPath(task["id"]), body)
			assertEquipmentNotFound(t, rec.Code, rec.Body.String())

			got := expectJSON(t, send(t, e, http.MethodGet, taskPath(task["id"]), nil), http.StatusOK, "get task")
			if got["name"] != "Task" || got["equipment_id"] != float64(eq) {
				t.Errorf("task after the refused update: name = %v, equipment_id = %v, want Task on %d", got["name"], got["equipment_id"], eq)
			}
		})
	}
}

func exceptionalBody(equipmentID int, extra map[string]any) map[string]any {
	body := map[string]any{
		"equipment_id":      equipmentID,
		"exceptional_label": "Replaced broken part",
		"date":              time.Now().Add(-time.Hour).UTC().Format(time.RFC3339),
	}
	for k, v := range extra {
		body[k] = v
	}
	return body
}

func TestCreateExceptionalIntervention_MissingEquipment_Is400AndStoresNothing(t *testing.T) {
	cases := []struct {
		name  string
		extra map[string]any
	}{
		{"without hours_at", nil},
		{"with hours_at", map[string]any{"hours_at": 500}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			e, _, _ := newTestServer(t)

			rec := send(t, e, http.MethodPost, "/api/interventions", exceptionalBody(missingEquipment, tc.extra))
			assertEquipmentNotFound(t, rec.Code, rec.Body.String())

			list := send(t, e, http.MethodGet, "/api/interventions", nil)
			if got := list.Body.String(); got != "[]\n" {
				t.Errorf("interventions after the refused create = %s, want none", got)
			}
		})
	}
}

func TestUpdateExceptionalIntervention_MissingEquipment_Is400AndChangesNothing(t *testing.T) {
	cases := []struct {
		name  string
		extra map[string]any
	}{
		{"without hours_at", nil},
		{"with hours_at", map[string]any{"hours_at": 500}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			e, h, _ := newTestServer(t)
			eq := seedHourEquipment(t, h, 100, time.Hour)
			created := expectJSON(t, send(t, e, http.MethodPost, "/api/interventions", exceptionalBody(eq, nil)),
				http.StatusCreated, "create intervention")
			path := "/api/interventions/" + itoa(int(created["id"].(float64)))
			if rec := uploadPhoto(t, e, int(created["id"].(float64)), "photo.png", pngBytes); rec.Code != http.StatusCreated {
				t.Fatalf("upload photo: expected 201, got %d (%s)", rec.Code, rec.Body.String())
			}

			rec := send(t, e, http.MethodPut, path, exceptionalBody(missingEquipment, tc.extra))
			assertEquipmentNotFound(t, rec.Code, rec.Body.String())

			got := expectJSON(t, send(t, e, http.MethodGet, path, nil), http.StatusOK, "get intervention")
			if got["equipment_id"] != float64(eq) {
				t.Errorf("equipment_id after the refused update = %v, want %d", got["equipment_id"], eq)
			}
			if photos := listPhotoFiles(t, e, int(created["id"].(float64))); len(photos) != 1 || photos[0].Missing {
				t.Errorf("photos after the refused update = %+v, want the one photo, still there", photos)
			}
		})
	}
}
