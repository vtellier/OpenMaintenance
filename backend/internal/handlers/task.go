package handlers

import (
	"database/sql"
	"errors"
	"log"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/attachments"
	dbpackage "github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/logic"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

const (
	// errEquipmentNotFound answers an equipment_id that matches no equipment.
	errEquipmentNotFound = "equipment not found"
	// errTaskNotFound answers a task_id that matches no task of the space.
	errTaskNotFound = "task not found"
)

// clientToday is the date the due status of a request's tasks counts from: the
// client's own, or the UTC date when it sends none ("Today" in
// doc/data-model.md). A date more than a day from the UTC date is in no
// timezone, so it comes from a wrong clock and is ignored.
func (h *Handler) clientToday(sent *string) (time.Time, error) {
	now := h.now().UTC()
	utc := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	if sent == nil {
		return utc, nil
	}
	today, err := time.Parse("2006-01-02", *sent)
	if err != nil {
		return time.Time{}, refusal("today must be a YYYY-MM-DD date")
	}
	if today.Before(utc.AddDate(0, 0, -1)) || today.After(utc.AddDate(0, 0, 1)) {
		return utc, nil
	}
	return today, nil
}

// enrichTask fills a task's computed due fields, as of today.
func (h *Handler) enrichTask(task *models.Task, today time.Time) {
	equipment, err := dbpackage.GetEquipment(h.DB, task.EquipmentID)
	if err != nil {
		return
	}

	// Without the history the status is unknown: computing it from none
	// would count from 0 and could show the task overdue.
	interventions, err := dbpackage.ListInterventionsByTask(h.DB, task.ID)
	if err != nil {
		log.Printf("load interventions of task %d: %v", task.ID, err)
		return
	}

	due := logic.ComputeDueStatus(*task, *equipment, interventions, today)
	task.DueStatus = due.Status
	task.Missing = due.Missing
	task.NextDueDate = due.NextDueDate
	task.NextDueHours = due.NextDueHours
	task.DueTrigger = due.Trigger
	task.DueInDays = due.DueInDays
	task.DueInHours = due.DueInHours
	task.Urgency = due.Urgency
}

// attachTaskPhotoCounts fills the PhotoCount of each task, all in the space
// spaceID, from a single grouped query over that space's photos, leaving
// counts at zero if the lookup fails.
func (h *Handler) attachTaskPhotoCounts(spaceID int64, tasks []models.Task) {
	counts, err := h.attachments().CountByOwner(attachments.TaskPhoto, spaceID)
	if err != nil {
		log.Printf("count the photos of the tasks of space %d: %v", spaceID, err)
		return
	}
	for i := range tasks {
		tasks[i].PhotoCount = counts[tasks[i].ID]
	}
}

// attachTaskPhotoCount fills the PhotoCount of one task, leaving it at zero
// if the lookup fails.
func (h *Handler) attachTaskPhotoCount(task *models.Task) {
	n, err := h.attachments().Count(attachments.TaskPhoto, task.ID)
	if err != nil {
		log.Printf("count the photos of task %d: %v", task.ID, err)
		return
	}
	task.PhotoCount = n
}

func (h *Handler) ListTasks(ctx echo.Context, slug string, params generated.ListTasksParams) error {
	today, err := h.clientToday(params.Today)
	if err != nil {
		return answerInvalidTask(ctx, err)
	}
	space, ok, err := h.pathSpace(ctx, slug)
	if !ok {
		return err
	}
	tasks, err := dbpackage.ListTasks(h.DB, space.ID)
	if err != nil {
		return err
	}

	for i := range tasks {
		h.enrichTask(&tasks[i], today)
	}
	h.attachTaskPhotoCounts(space.ID, tasks)

	return ctx.JSON(200, tasks)
}

func (h *Handler) ListTasksByEquipment(ctx echo.Context, equipmentId int, params generated.ListTasksByEquipmentParams) error {
	today, err := h.clientToday(params.Today)
	if err != nil {
		return answerInvalidTask(ctx, err)
	}
	equipment, ok, err := h.loadEquipment(ctx, equipmentId)
	if !ok {
		return err
	}
	tasks, err := dbpackage.ListTasksByEquipment(h.DB, equipmentId)
	if err != nil {
		return err
	}

	for i := range tasks {
		h.enrichTask(&tasks[i], today)
	}
	h.attachTaskPhotoCounts(equipment.SpaceID, tasks)

	return ctx.JSON(200, tasks)
}

func (h *Handler) CreateTask(ctx echo.Context, slug string, params generated.CreateTaskParams) error {
	today, err := h.clientToday(params.Today)
	if err != nil {
		return answerInvalidTask(ctx, err)
	}
	space, ok, err := h.pathSpace(ctx, slug)
	if !ok {
		return err
	}
	task := new(models.Task)
	if err := ctx.Bind(task); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}

	if task.EquipmentID <= 0 {
		return ctx.JSON(400, map[string]string{"error": "equipment_id is required and must be a positive integer"})
	}

	if task.Kind == "" {
		task.Kind = models.KindInterval
	}
	if _, err := validateTask(h.DB, space.ID, task); err != nil {
		return answerInvalidTask(ctx, err)
	}

	if err := dbpackage.CreateTask(h.DB, space.ID, task); err != nil {
		return answerStaleReference(ctx, err)
	}

	h.enrichTask(task, today)
	h.attachTaskPhotoCount(task)

	return ctx.JSON(201, task)
}

func (h *Handler) GetTask(ctx echo.Context, id int, params generated.GetTaskParams) error {
	today, err := h.clientToday(params.Today)
	if err != nil {
		return answerInvalidTask(ctx, err)
	}
	task, _, ok, err := h.loadTask(ctx, id)
	if !ok {
		return err
	}

	h.enrichTask(task, today)
	h.attachTaskPhotoCount(task)

	return ctx.JSON(200, task)
}

func (h *Handler) UpdateTask(ctx echo.Context, id int, params generated.UpdateTaskParams) error {
	today, err := h.clientToday(params.Today)
	if err != nil {
		return answerInvalidTask(ctx, err)
	}
	task := new(models.Task)
	if err := ctx.Bind(task); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}
	task.ID = id

	existing, spaceID, ok, err := h.loadTask(ctx, id)
	if !ok {
		return err
	}
	// The kind is fixed at creation: none sent keeps it, another is refused.
	if task.Kind == "" {
		task.Kind = existing.Kind
	} else if task.Kind != existing.Kind {
		return ctx.JSON(400, map[string]string{"error": "the task kind cannot be changed"})
	}

	equipment, err := validateTask(h.DB, spaceID, task)
	if err != nil {
		return answerInvalidTask(ctx, err)
	}

	// A task stays on its equipment: its interventions and their photos do.
	// An equipment that does not exist in the space is refused above.
	if task.EquipmentID != existing.EquipmentID {
		return ctx.JSON(400, map[string]string{"error": "a task cannot move to another equipment"})
	}

	// While the equipment does not track hours, the task's hours interval
	// cannot be set and the edit form hides it: an update that sends none
	// keeps the stored one (doc/data-model.md, Task rules; #181). It is
	// checked after validation, so the kept interval never counts as the
	// one interval the task needs.
	if task.Kind == models.KindInterval && task.HoursInterval == nil && existing.HoursInterval != nil {
		if !equipment.TracksHours {
			task.HoursInterval = existing.HoursInterval
		}
	}

	if err := dbpackage.UpdateTask(h.DB, spaceID, task); err != nil {
		return answerStaleReference(ctx, err)
	}
	// The body does not set it.
	task.CreatedAt = existing.CreatedAt

	h.enrichTask(task, today)
	h.attachTaskPhotoCount(task)

	return ctx.JSON(200, task)
}

// refusal is a task the client got wrong: a 400 with its message. Any other
// error from validateTask is a failure of the server, a generic 500.
type refusal string

func (r refusal) Error() string { return string(r) }

// answerInvalidTask answers what validateTask returned: a 400 for a refusal,
// the error itself (a 500) for anything else.
func answerInvalidTask(ctx echo.Context, err error) error {
	var r refusal
	if errors.As(err, &r) {
		return ctx.JSON(400, map[string]string{"error": r.Error()})
	}
	return err
}

// validateTask checks a task's fields against its kind (see "Task kinds" in
// doc/data-model.md), then that its equipment exists, whatever its kind and
// intervals, and returns it. An empty current_expiry_date reads as none.
func validateTask(db *sql.DB, spaceID int64, task *models.Task) (*models.Equipment, error) {
	if err := validateTaskFields(task); err != nil {
		return nil, err
	}

	equipment, err := dbpackage.GetEquipment(db, task.EquipmentID)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && equipment.SpaceID != spaceID) {
		return nil, refusal(errEquipmentNotFound)
	}
	if err != nil {
		return nil, err
	}
	if task.HoursInterval != nil && !equipment.TracksHours {
		return nil, refusal("hours_interval requires the equipment to have hour-meter tracking enabled")
	}
	return equipment, nil
}

// validateTaskFields checks the task's name, which it trims, and what its
// kind allows in its fields.
func validateTaskFields(task *models.Task) error {
	if err := requireName(&task.Name); err != nil {
		return err
	}
	if task.CurrentExpiryDate != nil && *task.CurrentExpiryDate == "" {
		task.CurrentExpiryDate = nil
	}

	switch task.Kind {
	case models.KindExpiry:
		if task.HoursInterval != nil || task.MonthsInterval != nil {
			return refusal("an expiry task has no hours_interval or months_interval")
		}
		if task.CurrentExpiryDate != nil && !isCalendarDate(*task.CurrentExpiryDate) {
			return refusal("current_expiry_date must be a YYYY-MM-DD date")
		}
		return nil
	case models.KindInterval:
		if task.CurrentExpiryDate != nil {
			return refusal("current_expiry_date is only for expiry tasks")
		}
		return validateTaskIntervals(task)
	}
	return refusal("kind must be interval or expiry")
}

// isCalendarDate reports whether s is a valid YYYY-MM-DD date.
func isCalendarDate(s string) bool {
	_, err := time.Parse("2006-01-02", s)
	return err == nil
}

func validateTaskIntervals(task *models.Task) error {
	if task.HoursInterval == nil && task.MonthsInterval == nil {
		return refusal("at least one of hours_interval or months_interval must be set")
	}

	if task.MonthsInterval != nil && *task.MonthsInterval < 1 {
		return refusal("months_interval must be at least 1")
	}
	if task.HoursInterval != nil && *task.HoursInterval < 1 {
		return refusal("hours_interval must be at least 1")
	}

	return nil
}

func (h *Handler) DeleteTask(ctx echo.Context, id int) error {
	if _, _, ok, err := h.loadTask(ctx, id); !ok {
		return err
	}
	if err := dbpackage.DeleteTask(h.DB, h.attachments(), id); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ctx.JSON(404, map[string]string{"error": "Task not found"})
		}
		return err
	}
	return ctx.NoContent(204)
}
