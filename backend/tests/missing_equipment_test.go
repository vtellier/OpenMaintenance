package tests

import (
	"net/http"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #239: a task or an exceptional intervention could name an equipment
// that does not exist, unless the task had an hours interval. It is refused
// with a 400 "equipment not found", like a missing group or task, and nothing
// is stored.

// missingID is an id that matches no row of any table in these tests.
const (
	missingID        = 9999
	missingEquipment = missingID
)

func assertEquipmentNotFound(t *testing.T, code int, body string) {
	t.Helper()
	if code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d (%s)", code, body)
	}
	if want := `{"error":"equipment not found"}`; body != want+"\n" && body != want {
		t.Errorf("body = %q, want %s", body, want)
	}
}

// taskBody is the body of a task named name on equipmentID, with extra merged in.
func taskBody(equipmentID int, name string, extra map[string]any) map[string]any {
	body := map[string]any{"equipment_id": equipmentID, "name": name}
	for k, v := range extra {
		body[k] = v
	}
	return body
}

// Issue #239: a task created on a missing equipment is refused, whatever its intervals.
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
			rec := send(t, e, http.MethodPost, "/api/spaces/my-space/tasks", taskBody(missingEquipment, "Task", tc.body))
			assertEquipmentNotFound(t, rec.Code, rec.Body.String())

			list := send(t, e, http.MethodGet, "/api/spaces/my-space/tasks", nil)
			if got := list.Body.String(); got != "[]\n" {
				t.Errorf("tasks after the refused create = %s, want none", got)
			}
		})
	}
}

// Issue #239: a task moved to a missing equipment is refused, whatever its intervals.
func TestUpdateTask_MissingEquipment_Is400AndChangesNothing(t *testing.T) {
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
			e, h, _ := newTestServer(t)
			eq := seedHourEquipment(t, h, 100, time.Hour)
			months := 6
			task := &models.Task{EquipmentID: eq, Name: "Task", MonthsInterval: &months}
			if tc.body["kind"] == "expiry" {
				expiry := day(60)
				task = &models.Task{EquipmentID: eq, Name: "Task", Kind: models.KindExpiry, CurrentExpiryDate: &expiry}
			}
			if err := db.CreateTask(h.DB, openSpace(t, h.DB).ID, task); err != nil {
				t.Fatalf("CreateTask: %v", err)
			}
			rec := send(t, e, http.MethodPut, "/api/tasks/"+itoa(task.ID), taskBody(missingEquipment, "Moved", tc.body))
			assertEquipmentNotFound(t, rec.Code, rec.Body.String())

			got := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(task.ID), nil), http.StatusOK, "get task")
			if got["name"] != "Task" || got["equipment_id"] != float64(eq) {
				t.Errorf("task after the refused update: name = %v, equipment_id = %v, want Task on %d", got["name"], got["equipment_id"], eq)
			}
		})
	}
}

// exceptionalBody is the body of an exceptional intervention on equipmentID.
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

// Issue #239: an exceptional intervention created on a missing equipment is refused.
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

			rec := send(t, e, http.MethodPost, "/api/spaces/my-space/interventions", exceptionalBody(missingEquipment, tc.extra))
			assertEquipmentNotFound(t, rec.Code, rec.Body.String())

			list := send(t, e, http.MethodGet, "/api/spaces/my-space/interventions", nil)
			if got := list.Body.String(); got != "[]\n" {
				t.Errorf("interventions after the refused create = %s, want none", got)
			}
		})
	}
}

// Issue #239: an exceptional intervention moved to a missing equipment is refused.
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
			label := "Replaced broken part"
			created := &models.Intervention{EquipmentID: &eq, ExceptionalLabel: &label, Date: time.Now().Add(-time.Hour)}
			if err := db.CreateIntervention(h.DB, openSpace(t, h.DB).ID, created); err != nil {
				t.Fatalf("CreateIntervention: %v", err)
			}
			path := "/api/interventions/" + itoa(created.ID)
			if rec := uploadPhoto(t, e, created.ID, "photo.png", pngBytes); rec.Code != http.StatusCreated {
				t.Fatalf("upload photo: expected 201, got %d (%s)", rec.Code, rec.Body.String())
			}

			rec := send(t, e, http.MethodPut, path, exceptionalBody(missingEquipment, tc.extra))
			assertEquipmentNotFound(t, rec.Code, rec.Body.String())

			got := expectJSON(t, send(t, e, http.MethodGet, path, nil), http.StatusOK, "get intervention")
			if got["equipment_id"] != float64(eq) {
				t.Errorf("equipment_id after the refused update = %v, want %d", got["equipment_id"], eq)
			}
			if photos := listPhotoFiles(t, e, created.ID); len(photos) != 1 || photos[0].Missing {
				t.Errorf("photos after the refused update = %+v, want the one photo, still there", photos)
			}
		})
	}
}
