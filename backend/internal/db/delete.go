package db

import (
	"database/sql"
	"strings"

	"github.com/vtellier/OpenMaintenance/internal/attachments"
)

// Deleting an owner (equipment, task, intervention) deletes it, everything it
// owns and their attachment rows in one transaction: on any failure nothing
// is deleted. The attachments' directories are removed only once that
// transaction is committed (doc/file-storage.md, "Entity deletion cascade").

// DeleteEquipment deletes an equipment, its tasks, all its interventions
// (exceptional ones included), its documents, its photo and the photos of its
// tasks and interventions. It returns
// sql.ErrNoRows, deleting nothing, when the equipment does not exist.
func DeleteEquipment(db *sql.DB, files *attachments.Store, id int) error {
	return deleteInTx(db, func(tx *sql.Tx) (func(), error) {
		if err := requireRow(tx, "equipments", id); err != nil {
			return nil, err
		}
		return deleteEquipment(tx, files, id)
	})
}

// deleteEquipment deletes, in tx, an equipment that exists and everything it
// owns. The caller runs removeFiles once tx is committed.
func deleteEquipment(tx *sql.Tx, files *attachments.Store, id int) (func(), error) {
	ids, err := queryIDs(tx, "SELECT id FROM interventions WHERE equipment_id = ?", id)
	if err != nil {
		return nil, err
	}
	taskIDs, err := queryIDs(tx, "SELECT id FROM tasks WHERE equipment_id = ?", id)
	if err != nil {
		return nil, err
	}
	removeFiles, err := files.DeleteEquipment(tx, id, taskIDs, ids)
	if err != nil {
		return nil, err
	}
	removals := []func(){removeFiles}

	// The photo rows of the tasks and of their interventions are already gone
	// with the equipment's above, so deleteTask finds none to delete; the
	// directories it would remove are under the equipment's anyway.
	for _, taskID := range taskIDs {
		removeFiles, err := deleteTask(tx, files, taskID)
		if err != nil {
			return nil, err
		}
		removals = append(removals, removeFiles)
	}
	if _, err := tx.Exec("DELETE FROM interventions WHERE equipment_id = ?", id); err != nil {
		return nil, err
	}
	if _, err := tx.Exec("DELETE FROM equipments WHERE id = ?", id); err != nil {
		return nil, err
	}
	return func() {
		for _, remove := range removals {
			remove()
		}
	}, nil
}

// DeleteSpace deletes a space with its data in one transaction: its
// equipments, as DeleteEquipment does, its groups, its memberships and its
// pending invites. No account is deleted. The files are removed once the
// transaction is committed (doc/spaces.md, "Deleting a space").
func DeleteSpace(db *sql.DB, files *attachments.Store, id int64) error {
	return deleteInTx(db, func(tx *sql.Tx) (func(), error) {
		equipmentIDs, err := queryIDs(tx, "SELECT id FROM equipments WHERE space_id = ?", id)
		if err != nil {
			return nil, err
		}
		var removals []func()
		for _, equipmentID := range equipmentIDs {
			removeFiles, err := deleteEquipment(tx, files, equipmentID)
			if err != nil {
				return nil, err
			}
			removals = append(removals, removeFiles)
		}
		for _, statement := range []string{
			"DELETE FROM groups WHERE space_id = ?",
			"DELETE FROM memberships WHERE space_id = ?",
			"DELETE FROM access_token_spaces WHERE space_id = ?",
			"DELETE FROM invites WHERE space_id = ?",
			"DELETE FROM spaces WHERE id = ?",
		} {
			if _, err := tx.Exec(statement, id); err != nil {
				return nil, err
			}
		}
		return func() {
			for _, remove := range removals {
				remove()
			}
		}, nil
	})
}

// DeleteTask deletes a task, its photos, its interventions and their photos. It returns
// sql.ErrNoRows, deleting nothing, when the task does not exist.
func DeleteTask(db *sql.DB, files *attachments.Store, id int) error {
	return deleteInTx(db, func(tx *sql.Tx) (func(), error) {
		if err := requireRow(tx, "tasks", id); err != nil {
			return nil, err
		}
		return deleteTask(tx, files, id)
	})
}

// DeleteIntervention deletes an intervention and its photos. It returns
// sql.ErrNoRows, deleting nothing, when the intervention does not exist.
func DeleteIntervention(db *sql.DB, files *attachments.Store, id int) error {
	return deleteInTx(db, func(tx *sql.Tx) (func(), error) {
		if err := requireRow(tx, "interventions", id); err != nil {
			return nil, err
		}
		return deleteInterventions(tx, files, "id = ?", id)
	})
}

// DeleteInterventionsTx deletes, in tx, the interventions the ids name and
// their photo rows. The caller runs removeFiles once tx is committed; it runs
// inside the caller's transaction, so an undo deletes the jobs and puts back
// what they changed together or not at all.
func DeleteInterventionsTx(tx *sql.Tx, files *attachments.Store, ids []int) (removeFiles func(), err error) {
	placeholders := make([]string, len(ids))
	args := make([]any, len(ids))
	for i, id := range ids {
		placeholders[i] = "?"
		args[i] = id
	}
	return deleteInterventions(tx, files, "id IN ("+strings.Join(placeholders, ",")+")", args...)
}

// requireRow returns sql.ErrNoRows when table, one of the owner tables above,
// has no row with this id.
func requireRow(tx *sql.Tx, table string, id int) error {
	var found int
	return tx.QueryRow("SELECT 1 FROM "+table+" WHERE id = ?", id).Scan(&found)
}

// deleteInTx runs del in a transaction, and once it is committed, the removal
// of the files it returns.
func deleteInTx(db *sql.DB, del func(tx *sql.Tx) (removeFiles func(), err error)) error {
	var removeFiles func()
	if err := InTx(db, func(tx *sql.Tx) (err error) {
		removeFiles, err = del(tx)
		return err
	}); err != nil {
		return err
	}
	removeFiles()
	return nil
}

// deleteTask deletes, in tx, a task, its photos, its interventions and their
// photo rows. The caller runs removeFiles once tx is committed.
func deleteTask(tx *sql.Tx, files *attachments.Store, id int) (removeFiles func(), err error) {
	var equipmentID int
	if err := tx.QueryRow("SELECT equipment_id FROM tasks WHERE id = ?", id).Scan(&equipmentID); err != nil {
		return nil, err
	}
	removeTaskFiles, err := files.DeleteAll(tx, attachments.TaskPhotos(equipmentID, id))
	if err != nil {
		return nil, err
	}
	removeInterventionFiles, err := deleteInterventions(tx, files, "task_id = ?", id)
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec("DELETE FROM tasks WHERE id = ?", id); err != nil {
		return nil, err
	}
	return func() {
		removeTaskFiles()
		removeInterventionFiles()
	}, nil
}

// deleteInterventions deletes, in tx, the interventions matching where and
// their photo rows. The caller runs removeFiles once tx is committed.
func deleteInterventions(tx *sql.Tx, files *attachments.Store, where string, args ...any) (removeFiles func(), err error) {
	photos, err := photosOf(tx, where, args...)
	if err != nil {
		return nil, err
	}
	removeFiles, err = files.DeleteAll(tx, photos...)
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec("DELETE FROM interventions WHERE "+where, args...); err != nil {
		return nil, err
	}
	return removeFiles, nil
}

// photosOf names the photos of each intervention matching where. An
// intervention without an equipment predates photos and has none, so it is
// left out.
func photosOf(tx *sql.Tx, where string, args ...any) ([]attachments.Owner, error) {
	rows, err := tx.Query("SELECT id, equipment_id FROM interventions WHERE "+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var photos []attachments.Owner
	for rows.Next() {
		var id int
		var equipmentID sql.NullInt64
		if err := rows.Scan(&id, &equipmentID); err != nil {
			return nil, err
		}
		if equipmentID.Valid {
			photos = append(photos, attachments.InterventionPhotos(int(equipmentID.Int64), id))
		}
	}
	return photos, rows.Err()
}

// queryIDs returns the ids a query selects.
func queryIDs(tx *sql.Tx, query string, args ...any) ([]int, error) {
	rows, err := tx.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var ids []int
	for rows.Next() {
		var id int
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}
