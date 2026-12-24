package db

import (
	"database/sql"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

const interventionColumns = "id, task_id, equipment_id, exceptional_label, date, location, performed_by, comments, hours_at, meter_start, expiry_date, created_at, updated_at"

func scanIntervention(s interface {
	Scan(...any) error
}, intervention *models.Intervention) error {
	var taskID sql.NullInt64
	var equipmentID sql.NullInt64
	var exceptionalLabel sql.NullString
	var hoursAt, meterStart sql.NullFloat64
	var expiryDate sql.NullString

	err := s.Scan(
		&intervention.ID,
		&taskID,
		&equipmentID,
		&exceptionalLabel,
		&intervention.Date,
		&intervention.Location,
		&intervention.PerformedBy,
		&intervention.Comments,
		&hoursAt,
		&meterStart,
		&expiryDate,
		&intervention.CreatedAt,
		&intervention.UpdatedAt,
	)
	if err != nil {
		return err
	}
	if taskID.Valid {
		v := int(taskID.Int64)
		intervention.TaskID = &v
	}
	if equipmentID.Valid {
		v := int(equipmentID.Int64)
		intervention.EquipmentID = &v
	}
	if exceptionalLabel.Valid {
		intervention.ExceptionalLabel = &exceptionalLabel.String
	}
	if hoursAt.Valid {
		intervention.HoursAt = &hoursAt.Float64
	}
	if meterStart.Valid {
		intervention.MeterStart = &meterStart.Float64
	}
	if expiryDate.Valid {
		intervention.ExpiryDate = &expiryDate.String
	}
	return nil
}

// CreateIntervention saves a new intervention and, in the same transaction,
// clears the current expiry date of the expiry task it replaces a part on
// (see clearReplacedExpiryDate) and ends the set-aside of the task it is
// logged on when it is dated on or after the day the task was set aside
// (see clearEndedSetAside).
func CreateIntervention(db *sql.DB, spaceID int64, intervention *models.Intervention) error {
	return InTx(db, func(tx *sql.Tx) error { return CreateInterventionTx(tx, spaceID, intervention) })
}

// CreateInterventionTx is CreateIntervention within the caller's transaction.
// It sets the intervention's id, which only holds once the caller commits.
// Its task, or for an exceptional intervention its equipment, must be in the
// space spaceID: otherwise it is refused with ErrTaskNotInSpace or
// ErrEquipmentNotInSpace, and the caller's transaction must be rolled back.
func CreateInterventionTx(tx *sql.Tx, spaceID int64, intervention *models.Intervention) error {
	intervention.CreatedAt = time.Now()
	intervention.UpdatedAt = time.Now()

	result, err := tx.Exec(
		"INSERT INTO interventions (task_id, equipment_id, exceptional_label, date, location, performed_by, comments, hours_at, meter_start, expiry_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		intervention.TaskID,
		intervention.EquipmentID,
		intervention.ExceptionalLabel,
		intervention.Date,
		intervention.Location,
		intervention.PerformedBy,
		intervention.Comments,
		intervention.HoursAt,
		intervention.MeterStart,
		intervention.ExpiryDate,
		intervention.CreatedAt,
		intervention.UpdatedAt,
	)
	if err != nil {
		return err
	}

	id, err := result.LastInsertId()
	if err != nil {
		return err
	}
	intervention.ID = int(id)
	if err := requireInterventionRefsInSpace(tx, spaceID, intervention); err != nil {
		return err
	}
	if err := fillTotal(tx, intervention); err != nil {
		return err
	}
	if err := clearReplacedExpiryDate(tx, intervention); err != nil {
		return err
	}
	return clearEndedSetAside(tx, intervention)
}

func GetIntervention(db *sql.DB, id int) (*models.Intervention, error) {
	row := db.QueryRow(
		"SELECT "+interventionColumns+" FROM interventions WHERE id = ?", id,
	)
	intervention := &models.Intervention{}
	if err := scanIntervention(row, intervention); err != nil {
		return nil, err
	}
	if err := fillTotal(db, intervention); err != nil {
		return nil, err
	}
	return intervention, nil
}

// fillTotal sets the computed total hours of one intervention.
func fillTotal(db querier, intervention *models.Intervention) error {
	var replacements models.Replacements
	if intervention.EquipmentID != nil {
		var err error
		if replacements, err = equipmentReplacements(db, *intervention.EquipmentID); err != nil {
			return err
		}
	}
	intervention.HoursTotal = replacements.TotalAt(*intervention)
	return nil
}

// UpdateInterventionTx saves an edited intervention within the caller's
// transaction, and clears the current expiry date of the expiry task it now
// replaces a part on (see clearReplacedExpiryDate). It has no variant that
// commits on its own: an edit is saved with the hour-meter reading it raises.
// It returns sql.ErrNoRows, changing nothing, when the intervention does not
// exist.
//
// spaceID is the intervention's space: a task or an equipment of another one
// is refused with ErrTaskNotInSpace or ErrEquipmentNotInSpace, and the
// caller's transaction must be rolled back.
func UpdateInterventionTx(tx *sql.Tx, spaceID int64, intervention *models.Intervention) error {
	return updateIntervention(tx, spaceID, intervention)
}

// execer is satisfied by both *sql.DB and *sql.Tx, so a write can run on its
// own or as part of a transaction.
type execer interface {
	Exec(query string, args ...any) (sql.Result, error)
}

func updateIntervention(db execQuerier, spaceID int64, intervention *models.Intervention) error {
	intervention.UpdatedAt = time.Now()

	res, err := db.Exec(
		"UPDATE interventions SET task_id = ?, equipment_id = ?, exceptional_label = ?, date = ?, location = ?, performed_by = ?, comments = ?, hours_at = ?, meter_start = ?, expiry_date = ?, updated_at = ? WHERE id = ?",
		intervention.TaskID,
		intervention.EquipmentID,
		intervention.ExceptionalLabel,
		intervention.Date,
		intervention.Location,
		intervention.PerformedBy,
		intervention.Comments,
		intervention.HoursAt,
		intervention.MeterStart,
		intervention.ExpiryDate,
		intervention.UpdatedAt,
		intervention.ID,
	)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil {
		return err
	} else if n == 0 {
		return sql.ErrNoRows
	}
	if err := requireInterventionRefsInSpace(db, spaceID, intervention); err != nil {
		return err
	}
	if err := fillTotal(db, intervention); err != nil {
		return err
	}
	return clearReplacedExpiryDate(db, intervention)
}

// clearReplacedExpiryDate clears the current expiry date of the task an
// intervention fits a part on: only interventions on an expiry task carry an
// expiry date, and that task's current expiry date belonged to the part just
// replaced, so it must not come back once the interventions are deleted
// (doc/data-model.md, Task rules).
// execQuerier is what a write that also checks a reference needs; *sql.Tx
// satisfies it.
type execQuerier interface {
	execer
	rowQuerier
	querier
}

func clearReplacedExpiryDate(db execer, intervention *models.Intervention) error {
	if intervention.TaskID == nil || intervention.ExpiryDate == nil {
		return nil
	}
	_, err := db.Exec(
		"UPDATE tasks SET current_expiry_date = NULL WHERE id = ? AND kind = ?",
		*intervention.TaskID, models.KindExpiry,
	)
	return err
}

// clearEndedSetAside ends the set-aside of the task an intervention is
// logged on, when the intervention is dated on or after the day the task was
// set aside: the work it waited for is done (doc/data-model.md, "Set aside").
// An older one, entered to fill the history or to give the task its starting
// point, does not end it. Both dates are YYYY-MM-DD text, so the string
// comparison is the chronological one. Deleting the intervention later does
// not set the task aside again: nothing is written back.
func clearEndedSetAside(db execer, intervention *models.Intervention) error {
	if intervention.TaskID == nil {
		return nil
	}
	_, err := db.Exec(
		"UPDATE tasks SET aside_reason = NULL, aside_note = NULL, aside_until = NULL, aside_since = NULL WHERE id = ? AND aside_since IS NOT NULL AND aside_since <= ?",
		*intervention.TaskID, intervention.Date,
	)
	return err
}

// ListInterventions returns the interventions of the equipments of a space.
func ListInterventions(db *sql.DB, spaceID int64) ([]models.Intervention, error) {
	interventions, err := queryInterventions(db, "equipment_id IN (SELECT id FROM equipments WHERE space_id = ?)", spaceID)
	if err != nil {
		return nil, err
	}
	replacements, err := spaceReplacements(db, spaceID)
	if err != nil {
		return nil, err
	}
	fillTotals(interventions, replacements)
	return interventions, nil
}

func ListInterventionsByTask(db *sql.DB, taskID int) ([]models.Intervention, error) {
	interventions, err := queryInterventions(db, "task_id = ?", taskID)
	if err != nil {
		return nil, err
	}
	replacements, err := loadReplacements(db, "equipment_id = (SELECT equipment_id FROM tasks WHERE id = ?)", taskID)
	if err != nil {
		return nil, err
	}
	fillTotals(interventions, replacements)
	return interventions, nil
}

// ListInterventionsByEquipment returns the interventions of an equipment,
// standard and exceptional alike: both carry its equipment_id.
func ListInterventionsByEquipment(db *sql.DB, equipmentID int) ([]models.Intervention, error) {
	interventions, err := queryInterventions(db, "equipment_id = ?", equipmentID)
	if err != nil {
		return nil, err
	}
	replacements, err := loadReplacements(db, "equipment_id = ?", equipmentID)
	if err != nil {
		return nil, err
	}
	fillTotals(interventions, replacements)
	return interventions, nil
}

// queryInterventions reads the interventions matching where, without their
// total hours.
func queryInterventions(db querier, where string, args ...any) ([]models.Intervention, error) {
	rows, err := db.Query("SELECT "+interventionColumns+" FROM interventions WHERE "+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	interventions := make([]models.Intervention, 0)
	for rows.Next() {
		intervention := models.Intervention{}
		if err := scanIntervention(rows, &intervention); err != nil {
			return nil, err
		}
		interventions = append(interventions, intervention)
	}
	return interventions, rows.Err()
}
