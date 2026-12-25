package tests

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #317, slice 3: photo_url on the tasks' and the interventions'
// answers (doc/data-model.md) — the address of the first photo, the oldest
// one whose file is there, absent when there is none.

// setPhotoUploadedAt pins the uploaded_at of one attachment row, so a test
// controls which photo is the oldest whatever the clock did between uploads.
func setPhotoUploadedAt(t *testing.T, h *handlers.Handler, table, ownerColumn string, ownerID int, name string, when time.Time) {
	t.Helper()
	if _, err := h.DB.Exec(
		`UPDATE `+table+` SET uploaded_at = ? WHERE `+ownerColumn+` = ? AND file_path LIKE ?`,
		when, ownerID, "%/"+name,
	); err != nil {
		t.Fatalf("set uploaded_at of %s: %v", name, err)
	}
}

// photoURL answers the photo_url of one answer, nil when the key is absent.
func photoURL(t *testing.T, rec *httptest.ResponseRecorder, what string) any {
	t.Helper()
	return expectJSON(t, rec, http.StatusOK, what)["photo_url"]
}

func TestTaskAnswer_PhotoURLIsTheFirstPhotoWhoseFileIsThere(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	path := "/api/tasks/" + itoa(taskID)

	if got := photoURL(t, request(e, http.MethodGet, path), "get"); got != nil {
		t.Fatalf("a task with no photo answers photo_url = %v, want it absent", got)
	}

	first := mustUploadTaskPhoto(t, e, taskID, "first.png")
	second := mustUploadTaskPhoto(t, e, taskID, "second.png")
	when := time.Now()
	setPhotoUploadedAt(t, h, "task_files", "task_id", taskID, first.Name, when.Add(-time.Hour))
	setPhotoUploadedAt(t, h, "task_files", "task_id", taskID, second.Name, when)

	// The oldest photo, not the newest.
	want := "/api/tasks/" + itoa(taskID) + "/files/" + first.Name
	if got := photoURL(t, request(e, http.MethodGet, path), "get"); got != want {
		t.Errorf("photo_url = %v, want %q", got, want)
	}

	// The oldest photo's file is gone: the next oldest whose file is there.
	removeFromDisk(t, filepath.Join(taskPhotoDir(baseDir, eqID, taskID), first.Name))
	want = "/api/tasks/" + itoa(taskID) + "/files/" + second.Name
	if got := photoURL(t, request(e, http.MethodGet, path), "get"); got != want {
		t.Errorf("photo_url with the oldest file gone = %v, want %q", got, want)
	}

	// No photo whose file is there: absent again.
	removeFromDisk(t, filepath.Join(taskPhotoDir(baseDir, eqID, taskID), second.Name))
	if got := photoURL(t, request(e, http.MethodGet, path), "get"); got != nil {
		t.Errorf("photo_url with every file gone = %v, want it absent", got)
	}
}

// Both task lists carry photo_url, and a task with no photo answers none.
func TestTaskLists_CarryPhotoURL(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	bareID := seedTask(t, h, eqID)
	photo := mustUploadTaskPhoto(t, e, taskID, "a.png")

	for _, path := range []string{
		"/api/spaces/my-space/tasks",
		"/api/equipments/" + itoa(eqID) + "/tasks",
	} {
		rec := request(e, http.MethodGet, path)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s: expected 200, got %d (%s)", path, rec.Code, rec.Body.String())
		}
		var list []map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
			t.Fatalf("GET %s: decode: %v", path, err)
		}
		byID := map[int]map[string]any{}
		for _, task := range list {
			byID[int(task["id"].(float64))] = task
		}
		if got := byID[taskID]["photo_url"]; got != photo.Url {
			t.Errorf("GET %s: photo_url = %v, want %q", path, got, photo.Url)
		}
		if got := byID[bareID]["photo_url"]; got != nil {
			t.Errorf("GET %s: a task with no photo answers photo_url = %v, want it absent", path, got)
		}
	}
}

// A request body cannot set photo_url: the create and update answers carry
// the real one, or none.
func TestTaskWriteAnswers_IgnoreABodyPhotoURL(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	body := map[string]any{"equipment_id": eqID, "name": "Oil change", "months_interval": 12, "photo_url": "https://evil.example/x.png"}

	created := createTaskJSON(t, e, body)
	if got := created["photo_url"]; got != nil {
		t.Errorf("create answers photo_url = %v, want it absent", got)
	}
	taskID := int(created["id"].(float64))
	photo := mustUploadTaskPhoto(t, e, taskID, "a.png")

	got := expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(taskID), body), http.StatusOK, "update")
	if got["photo_url"] != photo.Url {
		t.Errorf("update answers photo_url = %v, want %q", got["photo_url"], photo.Url)
	}
}

func TestInterventionAnswer_PhotoURLIsTheFirstPhotoWhoseFileIsThere(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)
	path := "/api/interventions/" + itoa(invID)

	if got := photoURL(t, request(e, http.MethodGet, path), "get"); got != nil {
		t.Fatalf("an intervention with no photo answers photo_url = %v, want it absent", got)
	}

	first := decodeFile(t, uploadPhoto(t, e, invID, "first.png", pngBytes))
	second := decodeFile(t, uploadPhoto(t, e, invID, "second.png", pngBytes))
	when := time.Now()
	setPhotoUploadedAt(t, h, "intervention_files", "intervention_id", invID, first.Name, when.Add(-time.Hour))
	setPhotoUploadedAt(t, h, "intervention_files", "intervention_id", invID, second.Name, when)

	want := "/api/interventions/" + itoa(invID) + "/files/" + first.Name
	if got := photoURL(t, request(e, http.MethodGet, path), "get"); got != want {
		t.Errorf("photo_url = %v, want %q", got, want)
	}

	removeFromDisk(t, filepath.Join(interventionPhotoDir(baseDir, eqID, invID), first.Name))
	want = "/api/interventions/" + itoa(invID) + "/files/" + second.Name
	if got := photoURL(t, request(e, http.MethodGet, path), "get"); got != want {
		t.Errorf("photo_url with the oldest file gone = %v, want %q", got, want)
	}

	removeFromDisk(t, filepath.Join(interventionPhotoDir(baseDir, eqID, invID), second.Name))
	if got := photoURL(t, request(e, http.MethodGet, path), "get"); got != nil {
		t.Errorf("photo_url with every file gone = %v, want it absent", got)
	}
}

// Both intervention lists carry photo_url.
func TestInterventionLists_CarryPhotoURL(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)
	bareID := seedIntervention(t, h, eqID, taskID)
	photo := decodeFile(t, uploadPhoto(t, e, invID, "a.png", pngBytes))

	for _, path := range []string{
		"/api/spaces/my-space/interventions",
		"/api/tasks/" + itoa(taskID) + "/interventions",
	} {
		rec := request(e, http.MethodGet, path)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s: expected 200, got %d (%s)", path, rec.Code, rec.Body.String())
		}
		var list []map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
			t.Fatalf("GET %s: decode: %v", path, err)
		}
		byID := map[int]map[string]any{}
		for _, inv := range list {
			byID[int(inv["id"].(float64))] = inv
		}
		if got := byID[invID]["photo_url"]; got != photo.Url {
			t.Errorf("GET %s: photo_url = %v, want %q", path, got, photo.Url)
		}
		if got := byID[bareID]["photo_url"]; got != nil {
			t.Errorf("GET %s: an intervention with no photo answers photo_url = %v, want it absent", path, got)
		}
	}
}

// A new intervention has no photo, whatever the body says; an edit answers
// the real photo_url, not the body's.
func TestInterventionWriteAnswers_IgnoreABodyPhotoURL(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	body := map[string]any{"equipment_id": eqID, "exceptional_label": "Repair", "date": today(), "photo_url": "https://evil.example/x.png"}

	created := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/interventions", body), http.StatusCreated, "log")
	if got := created["photo_url"]; got != nil {
		t.Errorf("create answers photo_url = %v, want it absent", got)
	}
	invID := int(created["id"].(float64))
	photo := decodeFile(t, uploadPhoto(t, e, invID, "a.png", pngBytes))

	got := expectJSON(t, send(t, e, http.MethodPut, "/api/interventions/"+itoa(invID), body), http.StatusOK, "update")
	if got["photo_url"] != photo.Url {
		t.Errorf("update answers photo_url = %v, want %q", got["photo_url"], photo.Url)
	}
}

// seedExceptionalIntervention logs a one-off repair on an equipment.
func seedExceptionalIntervention(t *testing.T, h *handlers.Handler, equipmentID int, label, date string) int {
	t.Helper()
	inv := &models.Intervention{EquipmentID: &equipmentID, ExceptionalLabel: &label, Date: date}
	if err := db.CreateIntervention(h.DB, openSpace(t, h.DB).ID, inv); err != nil {
		t.Fatalf("CreateIntervention: %v", err)
	}
	return inv.ID
}
