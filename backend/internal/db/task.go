package db

import (
	"database/sql"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

const taskColumns = "id, equipment_id, name, description, kind, hours_interval, months_interval, current_expiry_date, aside_reason, aside_note, aside_until, aside_since, created_at, updated_at"

func scanTask(s interface {
	Scan(...any) error
}, task *models.Task) error {
	var currentExpiryDate sql.NullString
	err := s.Scan(
		&task.ID,
		&task.EquipmentID,
		&task.Name,
		&task.Description,
		&task.Kind,
		&task.HoursInterval,
		&task.MonthsInterval,
		&currentExpiryDate,
		&task.AsideReason,
		&task.AsideNote,
		&task.AsideUntil,
		&task.AsideSince,
		&task.CreatedAt,
		&task.UpdatedAt,
	)
	if err != nil {
		return err
	}
	if currentExpiryDate.Valid {
		task.CurrentExpiryDate = &currentExpiryDate.String
	}
	return nil
}

// CreateTask inserts a task. Its equipment must be in the space spaceID, or it
// is refused with ErrEquipmentNotInSpace, storing nothing.
func CreateTask(db *sql.DB, spaceID int64, task *models.Task) error {
	return InTx(db, func(tx *sql.Tx) error { return CreateTaskTx(tx, spaceID, task) })
}

// CreateTaskTx is CreateTask within the caller's transaction, which a refusal
// must abort: a batch stores all its tasks or none.
func CreateTaskTx(tx *sql.Tx, spaceID int64, task *models.Task) error {
	task.CreatedAt = time.Now()
	task.UpdatedAt = time.Now()
	if task.Kind == "" {
		task.Kind = models.KindInterval
	}
	result, err := tx.Exec(
		"INSERT INTO tasks (equipment_id, name, description, kind, hours_interval, months_interval, current_expiry_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
		task.EquipmentID,
		task.Name,
		task.Description,
		task.Kind,
		task.HoursInterval,
		task.MonthsInterval,
		task.CurrentExpiryDate,
		task.CreatedAt,
		task.UpdatedAt,
	)
	if err != nil {
		return err
	}
	id, _ := result.LastInsertId()
	task.ID = int(id)
	return requireEquipmentInSpace(tx, spaceID, task.EquipmentID)
}

// GetTask reads a task, on its own or inside the caller's transaction.
func GetTask(db rowQuerier, id int) (*models.Task, error) {
	row := db.QueryRow("SELECT "+taskColumns+" FROM tasks WHERE id = ?", id)

	task := &models.Task{}
	if err := scanTask(row, task); err != nil {
		return nil, err
	}
	return task, nil
}

// UpdateTask saves a task's editable fields. The kind is fixed at creation
// and never written here. spaceID is the task's space: an equipment of another
// one is refused with ErrEquipmentNotInSpace, changing nothing.
func UpdateTask(db *sql.DB, spaceID int64, task *models.Task) error {
	task.UpdatedAt = time.Now()

	return InTx(db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(
			"UPDATE tasks SET equipment_id = ?, name = ?, description = ?, hours_interval = ?, months_interval = ?, current_expiry_date = ?, updated_at = ? WHERE id = ?",
			task.EquipmentID,
			task.Name,
			task.Description,
			task.HoursInterval,
			task.MonthsInterval,
			task.CurrentExpiryDate,
			task.UpdatedAt,
			task.ID,
		); err != nil {
			return err
		}
		return requireEquipmentInSpace(tx, spaceID, task.EquipmentID)
	})
}

// ListTasks returns the tasks of the equipments of a space.
func ListTasks(db *sql.DB, spaceID int64) ([]models.Task, error) {
	return listTasks(db, "SELECT "+taskColumns+" FROM tasks WHERE equipment_id IN (SELECT id FROM equipments WHERE space_id = ?)", spaceID)
}

// ListTasksByEquipment reads on its own or inside the caller's transaction.
func ListTasksByEquipment(db querier, equipmentID int) ([]models.Task, error) {
	return listTasks(db, "SELECT "+taskColumns+" FROM tasks WHERE equipment_id = ?", equipmentID)
}

// SetTaskAside stores the four set-aside values of a task, replacing the
// previous ones (doc/data-model.md, "Set aside"). A nil value clears the
// column.
func SetTaskAside(db *sql.DB, id int, reason, note, until, since *string) error {
	return InTx(db, func(tx *sql.Tx) error {
		_, err := tx.Exec(
			"UPDATE tasks SET aside_reason = ?, aside_note = ?, aside_until = ?, aside_since = ?, updated_at = ? WHERE id = ?",
			reason, note, until, since, time.Now(), id,
		)
		return err
	})
}

// ClearTaskAside brings a task back: its set-aside columns are cleared.
func ClearTaskAside(db *sql.DB, id int) error {
	return SetTaskAside(db, id, nil, nil, nil, nil)
}

// RestoreTaskStateTx puts back, in tx, the set-aside columns and the current
// expiry date an undo token held before a batch. A nil value clears the
// column. It runs inside the caller's transaction, so an undo restores the
// tasks and deletes the jobs together or not at all.
func RestoreTaskStateTx(tx *sql.Tx, id int, reason, note, until, since, currentExpiryDate *string) error {
	_, err := tx.Exec(
		"UPDATE tasks SET aside_reason = ?, aside_note = ?, aside_until = ?, aside_since = ?, current_expiry_date = ?, updated_at = ? WHERE id = ?",
		reason, note, until, since, currentExpiryDate, time.Now(), id,
	)
	return err
}

func listTasks(db querier, query string, args ...any) ([]models.Task, error) {
	rows, err := db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	tasks := make([]models.Task, 0)
	for rows.Next() {
		task := models.Task{}
		if err := scanTask(rows, &task); err != nil {
			return nil, err
		}
		tasks = append(tasks, task)
	}
	return tasks, rows.Err()
}
