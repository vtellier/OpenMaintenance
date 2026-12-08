package tests

import (
	"net/http"
	"testing"
	"time"
)

// Issue #203: an interval below 1 is rejected with a 400 on create and update.
func TestTaskInterval_BelowOneRejected(t *testing.T) {
	for _, field := range []string{"months_interval", "hours_interval"} {
		for _, v := range []int{0, -3} {
			e, h, _ := newTestServer(t)
			eq := seedHourEquipment(t, h, 100, time.Hour)

			body := map[string]any{"equipment_id": eq, "name": "Oil", field: v}
			rec := send(t, e, http.MethodPost, "/api/spaces/my-space/tasks", body)
			if rec.Code != http.StatusBadRequest {
				t.Errorf("POST %s=%d: expected 400, got %d (%s)", field, v, rec.Code, rec.Body.String())
			}

			ok := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/tasks", map[string]any{"equipment_id": eq, "name": "Oil", field: 6}), http.StatusCreated, "create valid")
			rec = send(t, e, http.MethodPut, taskPath(ok["id"]), body)
			if rec.Code != http.StatusBadRequest {
				t.Errorf("PUT %s=%d: expected 400, got %d (%s)", field, v, rec.Code, rec.Body.String())
			}
		}
	}
}
