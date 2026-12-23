package tests

import (
	"net/http"
	"testing"
)

// Issue #303: a PUT answers the computed fields as a GET does, not as the
// request body carries them.

func TestUpdateTask_AnswersTheStoredCreatedAt(t *testing.T) {
	e, h, _ := newTestServer(t)
	eq := seedEquipment(t, h)
	body := map[string]any{"equipment_id": eq, "name": "Oil change", "months_interval": 12}
	created := createTaskJSON(t, e, body)
	path := "/api/tasks/" + itoa(int(created["id"].(float64)))
	want := expectJSON(t, send(t, e, http.MethodGet, path, nil), http.StatusOK, "get")["created_at"]

	for name, sent := range map[string]map[string]any{
		"none sent":    body,
		"another sent": with(body, map[string]any{"created_at": "2001-02-03T04:05:06Z"}),
	} {
		got := expectJSON(t, send(t, e, http.MethodPut, path, sent), http.StatusOK, name)
		if got["created_at"] != want {
			t.Errorf("%s: created_at = %v, want %v", name, got["created_at"], want)
		}
	}
}

func TestUpdateIntervention_AnswersTheStoredCreatedAtAndPhotoCount(t *testing.T) {
	e, h, _ := newTestServer(t)
	eq := seedEquipment(t, h)
	body := map[string]any{"equipment_id": eq, "exceptional_label": "Repair", "date": "2020-01-01"}
	created := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/interventions", body),
		http.StatusCreated, "log")
	id := int(created["id"].(float64))
	path := "/api/interventions/" + itoa(id)
	if rec := uploadPhoto(t, e, id, "a.png", pngBytes); rec.Code != http.StatusCreated {
		t.Fatalf("upload: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
	want := expectJSON(t, send(t, e, http.MethodGet, path, nil), http.StatusOK, "get")

	for name, sent := range map[string]map[string]any{
		"none sent":   body,
		"others sent": with(body, map[string]any{"created_at": "2001-02-03T04:05:06Z", "photo_count": 7}),
	} {
		got := expectJSON(t, send(t, e, http.MethodPut, path, sent), http.StatusOK, name)
		if got["created_at"] != want["created_at"] {
			t.Errorf("%s: created_at = %v, want %v", name, got["created_at"], want["created_at"])
		}
		if got["photo_count"] != 1.0 {
			t.Errorf("%s: photo_count = %v, want 1", name, got["photo_count"])
		}
	}
}

// A new intervention has no photo, whatever the request body says.
func TestCreateIntervention_AnswersNoPhoto(t *testing.T) {
	e, h, _ := newTestServer(t)
	eq := seedEquipment(t, h)
	body := map[string]any{"equipment_id": eq, "exceptional_label": "Repair", "date": "2020-01-01", "photo_count": 7}
	got := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/interventions", body),
		http.StatusCreated, "log")
	if got["photo_count"] != 0.0 {
		t.Errorf("photo_count = %v, want 0", got["photo_count"])
	}
}
