package tests

import (
	"database/sql"
	"errors"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/hourmeter"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #239: when the equipment of an intervention vanishes between the
// handler's check and the save, RecordIntervention must not answer
// sql.ErrNoRows: UpdateIntervention reads that as "the intervention is gone"
// (404). It answers an error of its own, which the handler maps to the same
// 400 "equipment not found" as the up-front check.
func TestRecordIntervention_MissingEquipment_IsNotNoRows(t *testing.T) {
	_, h, _ := newTestServer(t)
	hours := 500.0
	equipmentID := missingEquipment
	inv := &models.Intervention{EquipmentID: &equipmentID, HoursAt: &hours, Date: time.Now()}

	err := db.InTx(h.DB, func(tx *sql.Tx) error { return hourmeter.RecordIntervention(tx, inv) })

	if err == nil {
		t.Fatal("expected an error for a missing equipment, got nil")
	}
	if errors.Is(err, sql.ErrNoRows) {
		t.Errorf("error = %v, must not be sql.ErrNoRows (read as a missing intervention)", err)
	}
	if !errors.Is(err, hourmeter.ErrEquipmentNotFound) {
		t.Errorf("error = %v, want hourmeter.ErrEquipmentNotFound", err)
	}
}
