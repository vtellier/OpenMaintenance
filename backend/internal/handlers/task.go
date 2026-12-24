package handlers

import (
	"database/sql"
	"errors"
	"log"
	"strings"
	"time"
	"unicode/utf8"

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
		// No equipment: no due fields, and no set-aside either.
		task.SetAside = nil
		return
	}
	attachSetAside(task, equipment, today)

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

// setAsideInEffect reports whether the stored set-aside of a task still
// holds as of today: it has not reached its until date. From that date on
// the API no longer returns set_aside, without rewriting anything
// (doc/data-model.md, "Set aside").
func setAsideInEffect(task *models.Task, today time.Time) bool {
	if task.AsideUntil == nil {
		return true
	}
	until, err := time.Parse("2006-01-02", *task.AsideUntil)
	return err != nil || today.Before(until)
}

// attachSetAside fills a task's SetAside from its stored columns, as of
// today: absent on a decommissioned equipment, and from the until date on.
// It always recomputes the field, so a value bound from a request body is
// never answered back.
func attachSetAside(task *models.Task, equipment *models.Equipment, today time.Time) {
	task.SetAside = nil
	if task.AsideReason == nil || task.AsideSince == nil {
		return
	}
	if equipment == nil || equipment.IsDecommissioned() {
		return
	}
	if !setAsideInEffect(task, today) {
		return
	}
	sa := &models.SetAside{Reason: *task.AsideReason, Since: *task.AsideSince, Until: task.AsideUntil}
	if task.AsideNote != nil {
		sa.Note = *task.AsideNote
	}
	task.SetAside = sa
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
	// Nor the set-aside: the request ignores it, the stored one is kept
	// and answered (doc/data-model.md, "Set aside").
	task.AsideReason = existing.AsideReason
	task.AsideNote = existing.AsideNote
	task.AsideUntil = existing.AsideUntil
	task.AsideSince = existing.AsideSince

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

// setAsideInput is the body of PUT /api/tasks/{id}/set-aside. The fields are
// pointers to tell an absent one from an empty one; an empty date reads as
// absent, like current_expiry_date.
type setAsideInput struct {
	Reason *string `json:"reason"`
	Note   *string `json:"note"`
	Until  *string `json:"until"`
	Since  *string `json:"since"`
}

// isAsideReason reports whether s is one of the four set-aside reasons.
func isAsideReason(s string) bool {
	switch s {
	case models.AsideReasonProfessional, models.AsideReasonPart, models.AsideReasonMoment, models.AsideReasonOther:
		return true
	}
	return false
}

// SetTaskAside sets a task aside, or changes its set-aside, and answers the
// task (doc/data-model.md, "Set aside"). Each refusal answers 400 with its
// reason and stores nothing.
func (h *Handler) SetTaskAside(ctx echo.Context, id int, params generated.SetTaskAsideParams) error {
	today, err := h.clientToday(params.Today)
	if err != nil {
		return answerInvalidTask(ctx, err)
	}
	task, _, ok, err := h.loadTask(ctx, id)
	if !ok {
		return err
	}
	equipment, err := dbpackage.GetEquipment(h.DB, task.EquipmentID)
	if err != nil {
		return err
	}

	in := new(setAsideInput)
	if err := ctx.Bind(in); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}

	// The refusals of doc/data-model.md, in their order.
	if in.Reason == nil || !isAsideReason(*in.Reason) {
		return ctx.JSON(400, map[string]string{"error": "reason must be professional, part, moment or other"})
	}
	reason := *in.Reason
	note := ""
	if in.Note != nil {
		note = strings.TrimSpace(*in.Note)
	}
	if reason == models.AsideReasonOther && note == "" {
		return ctx.JSON(400, map[string]string{"error": "Say what the task needs"})
	}
	if utf8.RuneCountInString(note) > 100 {
		return ctx.JSON(400, map[string]string{"error": "note is longer than 100 characters"})
	}
	var until *string
	if in.Until != nil && *in.Until != "" {
		if !isCalendarDate(*in.Until) {
			return ctx.JSON(400, map[string]string{"error": "until must be a YYYY-MM-DD date"})
		}
		untilDate, _ := time.Parse("2006-01-02", *in.Until)
		if !untilDate.After(today) {
			return ctx.JSON(400, map[string]string{"error": "until must be after today"})
		}
		until = in.Until
	}
	var since *string
	if in.Since != nil && *in.Since != "" {
		if !isCalendarDate(*in.Since) {
			return ctx.JSON(400, map[string]string{"error": "since must be a YYYY-MM-DD date"})
		}
		sinceDate, _ := time.Parse("2006-01-02", *in.Since)
		if sinceDate.After(today) {
			return ctx.JSON(400, map[string]string{"error": "since cannot be after today"})
		}
		since = in.Since
	} else if task.AsideSince != nil && setAsideInEffect(task, today) {
		// Without since, it is kept while the task is still set aside.
		since = task.AsideSince
	} else {
		d := today.Format("2006-01-02")
		since = &d
	}
	if equipment.IsDecommissioned() {
		return ctx.JSON(400, map[string]string{"error": "The equipment is out of service"})
	}

	var noteColumn *string
	if note != "" {
		noteColumn = &note
	}
	if err := dbpackage.SetTaskAside(h.DB, id, &reason, noteColumn, until, since); err != nil {
		return err
	}

	// Answer the task as stored: the write set a new updated_at, and the
	// set-aside the answer shows is the one the columns now hold.
	task, _, ok, err = h.loadTask(ctx, id)
	if !ok {
		return err
	}
	h.enrichTask(task, today)
	h.attachTaskPhotoCount(task)

	return ctx.JSON(200, task)
}

// BringBackTask brings a set-aside task back and answers it. On a task that
// is not set aside, it changes nothing and answers the same.
func (h *Handler) BringBackTask(ctx echo.Context, id int, params generated.BringBackTaskParams) error {
	today, err := h.clientToday(params.Today)
	if err != nil {
		return answerInvalidTask(ctx, err)
	}
	task, _, ok, err := h.loadTask(ctx, id)
	if !ok {
		return err
	}
	if task.AsideReason != nil || task.AsideNote != nil || task.AsideUntil != nil || task.AsideSince != nil {
		if err := dbpackage.ClearTaskAside(h.DB, id); err != nil {
			return err
		}
		// Answer the task as stored, with the updated_at the write set.
		task, _, ok, err = h.loadTask(ctx, id)
		if !ok {
			return err
		}
	}

	h.enrichTask(task, today)
	h.attachTaskPhotoCount(task)

	return ctx.JSON(200, task)
}
