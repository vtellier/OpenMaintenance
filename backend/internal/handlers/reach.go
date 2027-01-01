package handlers

import (
	"database/sql"
	"errors"
	"net/http"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// The routes that name a row by id load it and check its space in one step
// (doc/spaces.md, "Rows by id"): a row outside the caller's spaces answers
// exactly what a row that does not exist answers, 404 with the same body.
// Each loader returns the row and true, or has answered and returns false: the
// handler then returns the error it gives, nil once the 404 is written.

var (
	errEquipmentRowNotFound    = apierror.New(generated.ErrorCodeEquipmentNotFound, "Equipment not found", nil)
	errTaskRowNotFound         = apierror.New(generated.ErrorCodeTaskNotFound, "Task not found", nil)
	errInterventionRowNotFound = apierror.New(generated.ErrorCodeInterventionNotFound, "Intervention not found", nil)
)

// inCallerSpaces reports whether the space is one of the caller's: one the
// signed-in account is a member of, or on an open instance, its one space.
func (h *Handler) inCallerSpaces(ctx echo.Context, spaceID int64) (bool, error) {
	use, signedIn := ctx.Get(signedInKey).(db.SessionUse)
	if !signedIn {
		space, err := db.OpenInstanceSpace(h.DB)
		if errors.Is(err, db.ErrSpaceNotFound) {
			return false, nil
		}
		return err == nil && space.ID == spaceID, err
	}
	if !tokenAllows(ctx, spaceID) {
		return false, nil
	}
	return db.IsMember(h.DB, use.Account.ID, spaceID)
}

// notFound answers 404 with the given refusal.
func notFound(ctx echo.Context, refusal error) error {
	return refuse(ctx, http.StatusNotFound, refusal)
}

// reach decides the loaders' answer: the row is served when it was found and
// its space is one of the caller's. A lookup that failed for another reason
// is a 500.
func (h *Handler) reach(ctx echo.Context, lookupErr error, spaceID int64, refusal error) (bool, error) {
	if errors.Is(lookupErr, sql.ErrNoRows) {
		return false, notFound(ctx, refusal)
	}
	if lookupErr != nil {
		return false, lookupErr
	}
	ok, err := h.inCallerSpaces(ctx, spaceID)
	if err != nil {
		return false, err
	}
	if !ok {
		return false, notFound(ctx, refusal)
	}
	return true, nil
}

// loadEquipment returns the equipment with this id if it is in one of the
// caller's spaces.
func (h *Handler) loadEquipment(ctx echo.Context, id int) (*models.Equipment, bool, error) {
	equipment, err := db.GetEquipment(h.DB, id)
	var spaceID int64
	if equipment != nil {
		spaceID = equipment.SpaceID
	}
	ok, err := h.reach(ctx, err, spaceID, errEquipmentRowNotFound)
	if !ok {
		return nil, false, err
	}
	return equipment, true, nil
}

// loadGroup returns the group with this id if it is in one of the caller's
// spaces.
func (h *Handler) loadGroup(ctx echo.Context, id int) (*models.Group, bool, error) {
	group, err := db.GetGroup(h.DB, id)
	var spaceID int64
	if group != nil {
		spaceID = group.SpaceID
	}
	ok, err := h.reach(ctx, err, spaceID, errGroupNotFound)
	if !ok {
		return nil, false, err
	}
	return group, true, nil
}

// loadTask returns the task with this id and the space of its equipment, if
// that space is one of the caller's. A task whose equipment is gone reaches no
// space and is not found.
func (h *Handler) loadTask(ctx echo.Context, id int) (*models.Task, int64, bool, error) {
	task, err := db.GetTask(h.DB, id)
	var spaceID int64
	if err == nil {
		spaceID, err = equipmentSpace(h.DB, task.EquipmentID)
	}
	ok, err := h.reach(ctx, err, spaceID, errTaskRowNotFound)
	if !ok {
		return nil, 0, false, err
	}
	return task, spaceID, true, nil
}

// loadIntervention returns the intervention with this id and the space of its
// equipment, if that space is one of the caller's. An intervention with no
// equipment (saved before schema 3) reaches no space.
func (h *Handler) loadIntervention(ctx echo.Context, id int) (*models.Intervention, int64, bool, error) {
	inv, err := db.GetIntervention(h.DB, id)
	var spaceID int64
	if err == nil {
		if inv.EquipmentID == nil {
			err = sql.ErrNoRows
		} else {
			spaceID, err = equipmentSpace(h.DB, *inv.EquipmentID)
		}
	}
	ok, err := h.reach(ctx, err, spaceID, errInterventionRowNotFound)
	if !ok {
		return nil, 0, false, err
	}
	return inv, spaceID, true, nil
}

// answerStaleReference is the answer to the error of a write: when it found,
// in its own transaction, a reference to a row of another space (or gone since
// the check before it), the same 400 as the check before the write gives, or
// the 404 of pathSpace for a space deleted since; any other error is returned
// as it is, a 500.
func answerStaleReference(ctx echo.Context, err error) error {
	switch {
	case errors.Is(err, db.ErrSpaceNotFound):
		return refuse(ctx, http.StatusNotFound, errSpaceNotFound)
	case errors.Is(err, db.ErrGroupNotInSpace):
		return refuse(ctx, http.StatusBadRequest, errGroupNotFound)
	case errors.Is(err, db.ErrEquipmentNotInSpace):
		return refuse(ctx, http.StatusBadRequest, errUnknownEquipment)
	case errors.Is(err, db.ErrTaskNotInSpace):
		return refuse(ctx, http.StatusBadRequest, errUnknownTask)
	}
	return err
}

// dbReader is satisfied by *sql.DB and *sql.Tx, so a read can run on its own
// or inside the transaction that writes, as a batch log's checks do.
type dbReader interface {
	Query(query string, args ...any) (*sql.Rows, error)
	QueryRow(query string, args ...any) *sql.Row
}

// equipmentSpace is the id of the space of an equipment, sql.ErrNoRows when
// there is no such equipment.
func equipmentSpace(conn dbReader, equipmentID int) (int64, error) {
	return db.EquipmentSpaceID(conn, equipmentID)
}
