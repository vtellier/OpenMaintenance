package tests

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/labstack/echo/v4"
)

// Issue #316 (slice 1): POST /api/spaces/{slug}/interventions/batch logs a
// day's work in one request, all or nothing (doc/data-model.md, "Logging
// several jobs"). Each job is checked by the rules of the single route, in
// the list's order; a refused one stores nothing and answers 400 with the
// reason and the job's place in the list, from 0.

// batchPost sends a batch log request.
func batchPost(t *testing.T, e *echo.Echo, jobs []map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	return send(t, e, http.MethodPost, "/api/spaces/my-space/interventions/batch",
		map[string]any{"interventions": jobs})
}

// batchRefusal decodes the answer of a refused batch: the reason and the
// index of the refused job.
func batchRefusal(t *testing.T, rec *httptest.ResponseRecorder) (string, int) {
	t.Helper()
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}
	var b struct {
		Error string `json:"error"`
		Index *int   `json:"index"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &b); err != nil {
		t.Fatalf("decode refusal: %v (%s)", err, rec.Body.String())
	}
	if b.Index == nil {
		t.Fatalf("refusal has no index: %s", rec.Body.String())
	}
	return b.Error, *b.Index
}

// listSpaceInterventions reads the interventions of the open instance's space.
func listSpaceInterventions(t *testing.T, e *echo.Echo) []map[string]any {
	t.Helper()
	return decode[[]map[string]any](t, send(t, e, http.MethodGet, "/api/spaces/my-space/interventions", nil), http.StatusOK)
}

// A job refused in the middle of the batch stores nothing, not even the jobs
// before it, and the answer names its place in the list.
func TestBatchLog_RefusedJobInTheMiddle_StoresNothing(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	eq := seedEquipment(t, h)
	taskA := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Oil change", "months_interval": 6})
	taskB := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Filter change", "months_interval": 6})

	rec := batchPost(t, e, []map[string]any{
		{"task_id": taskA["id"], "date": day(0)},
		{"task_id": 9999, "date": day(0)},
		{"task_id": taskB["id"], "date": day(0)},
	})

	reason, index := batchRefusal(t, rec)
	if reason != "task not found" {
		t.Errorf("error = %q, want %q", reason, "task not found")
	}
	if index != 1 {
		t.Errorf("index = %d, want 1 (the refused job's place in the list)", index)
	}
	if list := listSpaceInterventions(t, e); len(list) != 0 {
		t.Errorf("interventions after the refused batch = %d, want 0 (all or nothing)", len(list))
	}
}
