package tests

import (
	"net/http"
	"strings"
	"testing"
)

// Issue #229: creating an hours task looks the equipment up. Only an equipment
// that does not exist gives the 400; a database failure is a generic 500 and
// leaks nothing of the driver's message.
func TestCreateTask_EquipmentLookupFailure(t *testing.T) {
	tests := []struct {
		name          string
		breakLookup   bool
		equipmentID   int
		wantCode      int
		wantBody      string
		wantNotInBody string
	}{
		{"unknown equipment is a 400", false, 9999, http.StatusBadRequest, "equipment not found", ""},
		{"database failure is a generic 500", true, 1, http.StatusInternalServerError, `{"error":"internal error"}`, "equipments"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			e, h, _ := newTestServer(t)
			captureLog(t)
			if tt.breakLookup {
				// The sign-in gate still works; only the equipment lookup fails.
				if _, err := h.DB.Exec(`ALTER TABLE equipments RENAME TO equipments_gone`); err != nil {
					t.Fatalf("break the lookup: %v", err)
				}
			}
			rec := send(t, e, http.MethodPost, "/api/spaces/my-space/tasks", map[string]any{"equipment_id": tt.equipmentID, "name": "Oil", "hours_interval": 100})
			if rec.Code != tt.wantCode {
				t.Fatalf("expected %d, got %d (%s)", tt.wantCode, rec.Code, rec.Body.String())
			}
			if !strings.Contains(rec.Body.String(), tt.wantBody) {
				t.Errorf("body = %s, want it to hold %q", rec.Body.String(), tt.wantBody)
			}
			if tt.wantNotInBody != "" && strings.Contains(rec.Body.String(), tt.wantNotInBody) {
				t.Errorf("body = %s leaks %q", rec.Body.String(), tt.wantNotInBody)
			}
		})
	}
}
