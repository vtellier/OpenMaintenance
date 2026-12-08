package db

import (
	"database/sql"
	"errors"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

// A row never points at a row of another space (doc/spaces.md, "References
// between rows"), and the database does not enforce it. The writes that store
// a reference check it themselves, in their own transaction, after their first
// write: that write holds SQLite's write lock, so what the check reads cannot
// change before the transaction ends. A refusal rolls the write back.
var (
	ErrGroupNotInSpace     = errors.New("group is not in the space")
	ErrEquipmentNotInSpace = errors.New("equipment is not in the space")
	ErrTaskNotInSpace      = errors.New("task is not in the space")
)

// exists reports whether the query finds a row.
func exists(q rowQuerier, query string, args ...any) (bool, error) {
	var found int
	err := q.QueryRow(query, args...).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

// requireSpaceExists fails with ErrSpaceNotFound when the space is gone: a
// create that raced DeleteSpace rolls back instead of leaving a row in a space
// that no longer exists.
func requireSpaceExists(q rowQuerier, spaceID int64) error {
	ok, err := exists(q, `SELECT 1 FROM spaces WHERE id = ?`, spaceID)
	if err == nil && !ok {
		return ErrSpaceNotFound
	}
	return err
}

// requireGroupInSpace fails with ErrGroupNotInSpace unless the equipment's
// group is one of the space's; an equipment with no group passes.
func requireGroupInSpace(q rowQuerier, spaceID int64, groupID *int) error {
	if groupID == nil {
		return nil
	}
	ok, err := exists(q, `SELECT 1 FROM groups WHERE id = ? AND space_id = ?`, *groupID, spaceID)
	if err == nil && !ok {
		return ErrGroupNotInSpace
	}
	return err
}

func requireEquipmentInSpace(q rowQuerier, spaceID int64, equipmentID int) error {
	ok, err := exists(q, `SELECT 1 FROM equipments WHERE id = ? AND space_id = ?`, equipmentID, spaceID)
	if err == nil && !ok {
		return ErrEquipmentNotInSpace
	}
	return err
}

// requireTaskInSpace: a task is in the space of its equipment.
func requireTaskInSpace(q rowQuerier, spaceID int64, taskID int) error {
	ok, err := exists(q, `SELECT 1 FROM tasks WHERE id = ? AND equipment_id IN (SELECT id FROM equipments WHERE space_id = ?)`, taskID, spaceID)
	if err == nil && !ok {
		return ErrTaskNotInSpace
	}
	return err
}

// requireInterventionRefsInSpace checks what an intervention points at: its
// task, or for an exceptional intervention its equipment.
func requireInterventionRefsInSpace(q rowQuerier, spaceID int64, in *models.Intervention) error {
	if in.TaskID != nil {
		return requireTaskInSpace(q, spaceID, *in.TaskID)
	}
	if in.EquipmentID != nil {
		return requireEquipmentInSpace(q, spaceID, *in.EquipmentID)
	}
	return nil
}
