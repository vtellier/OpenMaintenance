package tests

import (
	"net/http"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #238: updating an intervention that does not exist answered 200, and
// its side effects were written all the same: it raised the equipment's
// reading and cleared the task's current expiry date. It answers 404, as
// openapi.yaml documents, and changes nothing.
func TestUpdateIntervention_MissingIntervention_Is404AndChangesNothing(t *testing.T) {
	t.Run("raises no hour-meter reading", func(t *testing.T) {
		f, h := newMeterFixture(t)
		eq := seedHourEquipment(t, h, 100, 72*time.Hour)
		task := seedTask(t, h, eq)
		before := f.equipment(eq)

		rec := f.do(http.MethodPut, "/interventions/"+itoa(missingID), interventionBody(task, 500))
		f.expect(rec, http.StatusNotFound, "update missing intervention")

		after := f.equipment(eq)
		assertReading(t, after, 100)
		assertFreshnessUnchanged(t, before, after)
		if list := listInterventions(t, f); len(list) != 0 {
			t.Errorf("interventions after the refused update = %d, want 0", len(list))
		}
	})

	t.Run("clears no expiry date", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		eq := seedEquipment(t, h)
		expiry := day(30)
		task := &models.Task{EquipmentID: eq, Name: "Replace CO2 cartridge", Kind: models.KindExpiry, CurrentExpiryDate: &expiry}
		if err := db.CreateTask(h.DB, openSpace(t, h.DB).ID, task); err != nil {
			t.Fatalf("CreateTask: %v", err)
		}

		rec := send(t, e, http.MethodPut, "/api/interventions/"+itoa(missingID), map[string]any{
			"task_id": task.ID, "date": time.Now().Add(-time.Hour).UTC().Format(time.RFC3339), "expiry_date": day(365),
		})
		if rec.Code != http.StatusNotFound {
			t.Fatalf("expected 404, got %d (%s)", rec.Code, rec.Body.String())
		}

		got := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(task.ID), nil), http.StatusOK, "get task")
		if got["current_expiry_date"] != day(30) {
			t.Errorf("current_expiry_date = %v, want %v kept", got["current_expiry_date"], day(30))
		}
	})
}
