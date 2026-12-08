package tests

import (
	"database/sql"
	"errors"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #233: the same-space check of a reference runs in the transaction that
// writes it, so a group, an equipment or a task deleted or moved between a
// check and the write cannot be pointed at. Whoever calls the write is
// refused, not only the handlers that check first. Nothing is stored.
func TestWrites_RefuseAReferenceToAnotherSpaceAndStoreNothing(t *testing.T) {
	w := newCrossWorld(t)
	a := openSpace(t, w.h.DB)
	groupOfB, eqOfB, taskOfB := w.b.group, w.b.eq, w.b.task
	past := time.Now().Add(-time.Hour)
	label := "Repair"

	for _, tc := range []struct {
		name string
		want error
		run  func() error
	}{
		{"create an equipment in a group of another space", db.ErrGroupNotInSpace, func() error {
			return db.CreateEquipment(w.h.DB, a, &models.Equipment{Name: "x", GroupID: &groupOfB})
		}},
		{"update an equipment into a group of another space", db.ErrGroupNotInSpace, func() error {
			return db.UpdateEquipment(w.h.DB, a.ID, &models.Equipment{ID: w.a.eq, Name: "x", GroupID: &groupOfB})
		}},
		{"create a task on an equipment of another space", db.ErrEquipmentNotInSpace, func() error {
			m := 1
			return db.CreateTask(w.h.DB, a.ID, &models.Task{EquipmentID: eqOfB, Name: "x", MonthsInterval: &m})
		}},
		{"move a task to an equipment of another space", db.ErrEquipmentNotInSpace, func() error {
			m := 1
			return db.UpdateTask(w.h.DB, a.ID, &models.Task{ID: w.a.task, EquipmentID: eqOfB, Name: "x", MonthsInterval: &m})
		}},
		{"create an intervention on a task of another space", db.ErrTaskNotInSpace, func() error {
			return db.InTx(w.h.DB, func(tx *sql.Tx) error {
				return db.CreateInterventionTx(tx, a.ID, &models.Intervention{TaskID: &taskOfB, EquipmentID: &w.a.eq, Date: past})
			})
		}},
		{"create an exceptional intervention on an equipment of another space", db.ErrEquipmentNotInSpace, func() error {
			return db.InTx(w.h.DB, func(tx *sql.Tx) error {
				return db.CreateInterventionTx(tx, a.ID, &models.Intervention{EquipmentID: &eqOfB, ExceptionalLabel: &label, Date: past})
			})
		}},
		{"point an intervention at a task of another space", db.ErrTaskNotInSpace, func() error {
			return db.InTx(w.h.DB, func(tx *sql.Tx) error {
				return db.UpdateInterventionTx(tx, a.ID, &models.Intervention{ID: w.a.inv, TaskID: &taskOfB, EquipmentID: &w.a.eq, Date: past})
			})
		}},
		{"point an intervention at an equipment of another space", db.ErrEquipmentNotInSpace, func() error {
			return db.InTx(w.h.DB, func(tx *sql.Tx) error {
				return db.UpdateInterventionTx(tx, a.ID, &models.Intervention{ID: w.a.inv, EquipmentID: &eqOfB, ExceptionalLabel: &label, Date: past})
			})
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			before := w.snapshot(t)
			if err := tc.run(); !errors.Is(err, tc.want) {
				t.Errorf("got %v, want %v", err, tc.want)
			}
			if after := w.snapshot(t); after != before {
				t.Errorf("the data changed:\nbefore:\n%s\nafter:\n%s", before, after)
			}
		})
	}
}
