package handlers

import (
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/apierror"
	dbpackage "github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/hourmeter"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// The undo token of a batch log (doc/data-model.md, "Logging several jobs").
// The server keeps nothing: the client holds the token the batch answered and
// sends it back as it is. It names the new jobs with the updated_at the batch
// left, so an edit or a delete since is detected, and every equipment and
// task the jobs touched with what they hold before and after, so a reading, a
// set-aside or an expiry date that moved since is detected. An entry whose
// before equals its after names something the jobs touched without changing.

type undoIntervention struct {
	ID        int       `json:"id"`
	UpdatedAt time.Time `json:"updated_at"`
}

// undoReading is an equipment's reading and its freshness, before or after.
type undoReading struct {
	Hours          *float64   `json:"hours"`
	HoursUpdatedAt *time.Time `json:"hours_updated_at"`
}

type undoEquipment struct {
	ID int `json:"id"`
	// Before is a pointer so a token without a before object is refused
	// rather than read as an empty one, which would clear what it names.
	Before *undoReading `json:"before"`
	After  undoReading  `json:"after"`
}

// undoTaskState is a task's stored set-aside and current expiry date, before
// or after. The set-aside is the stored one (the four columns), not the
// computed answer of a task read: nil when the columns are all empty.
type undoTaskState struct {
	SetAside          *models.SetAside `json:"set_aside"`
	CurrentExpiryDate *string          `json:"current_expiry_date"`
}

type undoTask struct {
	ID     int            `json:"id"`
	Before *undoTaskState `json:"before"`
	After  undoTaskState  `json:"after"`
}

type undoToken struct {
	Interventions []undoIntervention `json:"interventions"`
	Equipments    []undoEquipment    `json:"equipments"`
	Tasks         []undoTask         `json:"tasks"`
}

// readingOf reads an equipment's reading and freshness as the token holds them.
func readingOf(eq *models.Equipment) undoReading {
	return undoReading{Hours: eq.Hours, HoursUpdatedAt: eq.HoursUpdatedAt}
}

// sameInstant reports whether a stored timestamp and the one a token carries
// name the same instant. A web client round-trips the token through
// JavaScript Dates, which keep milliseconds only and truncate the rest: a
// carried timestamp already truncated to the millisecond matches the stored
// one when they agree at that precision. A carried timestamp with finer
// digits keeps the exact comparison, so an edit between the batch and the
// undo is still detected.
func sameInstant(stored, carried time.Time) bool {
	if stored.Equal(carried) {
		return true
	}
	return carried.Equal(carried.Truncate(time.Millisecond)) &&
		stored.Truncate(time.Millisecond).Equal(carried)
}

// sameReading reports whether two readings hold the same value and freshness.
// Timestamps compare as instants: the token round-trips through JSON, at
// whatever precision the client keeps (sameInstant).
func sameReading(a, b undoReading) bool {
	if (a.Hours == nil) != (b.Hours == nil) {
		return false
	}
	if a.Hours != nil && *a.Hours != *b.Hours {
		return false
	}
	if (a.HoursUpdatedAt == nil) != (b.HoursUpdatedAt == nil) {
		return false
	}
	if a.HoursUpdatedAt != nil && !sameInstant(*a.HoursUpdatedAt, *b.HoursUpdatedAt) {
		return false
	}
	return true
}

// stringValue reads a nullable column as the token holds it: absent is "".
func stringValue(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// taskStateOf reads a task's stored set-aside and current expiry date as the
// token holds them. The set-aside is present exactly when its columns are:
// aside_reason is written with them and cleared with them.
func taskStateOf(task *models.Task) undoTaskState {
	state := undoTaskState{CurrentExpiryDate: task.CurrentExpiryDate}
	if task.AsideReason != nil {
		state.SetAside = &models.SetAside{
			Reason: *task.AsideReason,
			Note:   stringValue(task.AsideNote),
			Until:  task.AsideUntil,
			Since:  stringValue(task.AsideSince),
		}
	}
	return state
}

// sameTaskState reports whether two task states hold the same set-aside and
// expiry date. An absent note reads as "", like an empty column.
func sameTaskState(a, b undoTaskState) bool {
	if (a.CurrentExpiryDate == nil) != (b.CurrentExpiryDate == nil) {
		return false
	}
	if a.CurrentExpiryDate != nil && *a.CurrentExpiryDate != *b.CurrentExpiryDate {
		return false
	}
	if (a.SetAside == nil) != (b.SetAside == nil) {
		return false
	}
	if a.SetAside == nil {
		return true
	}
	ca, cb := *a.SetAside, *b.SetAside
	return ca.Reason == cb.Reason && ca.Note == cb.Note && ca.Since == cb.Since &&
		(ca.Until == nil) == (cb.Until == nil) &&
		(ca.Until == nil || *ca.Until == *cb.Until)
}

// columns maps a token task state to the columns an undo writes back: nil
// clears, an empty note reads as none, as the set-aside route stores it.
func (s undoTaskState) columns() (reason, note, until, since *string, currentExpiryDate *string) {
	currentExpiryDate = s.CurrentExpiryDate
	if s.SetAside == nil {
		return nil, nil, nil, nil, currentExpiryDate
	}
	reason = &s.SetAside.Reason
	since = &s.SetAside.Since
	until = s.SetAside.Until
	if s.SetAside.Note != "" {
		note = &s.SetAside.Note
	}
	return reason, note, until, since, currentExpiryDate
}

// undoCapture snapshots what a batch's jobs touch, before their side effects,
// so the batch's answer can carry each equipment's and task's before and after.
type undoCapture struct {
	before    map[int]undoReading
	tasks     map[int]undoTaskState
	eqOrder   []int
	taskOrder []int
}

func newUndoCapture() *undoCapture {
	return &undoCapture{before: map[int]undoReading{}, tasks: map[int]undoTaskState{}}
}

// touch snapshots the equipment and the task of a job, once each, before the
// job's side effects run. It runs inside the batch's transaction.
func (c *undoCapture) touch(tx *sql.Tx, job *models.Intervention) error {
	if job.EquipmentID != nil {
		if _, seen := c.before[*job.EquipmentID]; !seen {
			eq, err := dbpackage.GetEquipmentTx(tx, *job.EquipmentID)
			if err != nil {
				return err
			}
			c.before[*job.EquipmentID] = readingOf(eq)
			c.eqOrder = append(c.eqOrder, *job.EquipmentID)
		}
	}
	if job.TaskID != nil {
		if _, seen := c.tasks[*job.TaskID]; !seen {
			task, err := dbpackage.GetTask(tx, *job.TaskID)
			if err != nil {
				return err
			}
			c.tasks[*job.TaskID] = taskStateOf(task)
			c.taskOrder = append(c.taskOrder, *job.TaskID)
		}
	}
	return nil
}

// token builds the undo token of a batch, inside its transaction: the jobs
// with the updated_at the batch left, and every touched equipment and task
// with its before and after.
func (c *undoCapture) token(tx *sql.Tx, jobs []models.Intervention) (undoToken, error) {
	token := undoToken{
		Interventions: make([]undoIntervention, 0, len(jobs)),
		Equipments:    make([]undoEquipment, 0, len(c.eqOrder)),
		Tasks:         make([]undoTask, 0, len(c.taskOrder)),
	}
	for i := range jobs {
		token.Interventions = append(token.Interventions, undoIntervention{ID: jobs[i].ID, UpdatedAt: jobs[i].UpdatedAt})
	}
	for _, id := range c.eqOrder {
		eq, err := dbpackage.GetEquipmentTx(tx, id)
		if err != nil {
			return undoToken{}, err
		}
		before := c.before[id]
		token.Equipments = append(token.Equipments, undoEquipment{ID: id, Before: &before, After: readingOf(eq)})
	}
	for _, id := range c.taskOrder {
		task, err := dbpackage.GetTask(tx, id)
		if err != nil {
			return undoToken{}, err
		}
		before := c.tasks[id]
		token.Tasks = append(token.Tasks, undoTask{ID: id, Before: &before, After: taskStateOf(task)})
	}
	return token, nil
}

// errUndoMoved is the refusal of an undo when anything moved since the batch:
// a job edited or deleted, or a reading, a set-aside or an expiry date no
// longer what the batch left (doc/data-model.md, "Logging several jobs").
var errUndoMoved = apierror.New(generated.ErrorCodeChangedSince, "Something changed since", nil)

// undoOutside names an equipment or task id of the token outside the space of
// the path: the undo answers 404 with the row's not-found message and touches
// nothing. An intervention id outside the space is not named here: it answers
// 409 like one deleted since, so the answer does not tell whether a foreign id
// exists (doc/spaces.md, "Rows by id").
type undoOutside struct{ refusal error }

func (e *undoOutside) Error() string { return e.refusal.Error() }

// UndoInterventionBatch takes back a batch log (doc/data-model.md, "Logging
// several jobs"; doc/gui/interventions.md, "Undo"). The body is the undo token
// of the batch's answer, sent back as it is. In one transaction it deletes the
// named jobs with their photos and puts back what they changed: each
// equipment's reading and freshness, each task's set-aside and current expiry
// date. It is refused, with nothing changed, when anything moved since, and it
// can only touch the space named in the path: an equipment or task id outside
// it answers 404, an intervention id 409 like one deleted since, so the answer
// does not tell a foreign id from a deleted one. A token that names nothing
// changes nothing.
func (h *Handler) UndoInterventionBatch(ctx echo.Context, slug string) error {
	space, ok, err := h.pathSpace(ctx, slug)
	if !ok {
		return err
	}
	var token undoToken
	if err := ctx.Bind(&token); err != nil {
		return ctx.JSON(http.StatusBadRequest, map[string]string{"error": err.Error()})
	}
	if err := validateUndoToken(&token, h.now()); err != nil {
		return answerInvalidTask(ctx, err)
	}

	var removeFiles func()
	// The transaction takes the write lock first (db.InWriteTx): the checks
	// read before the deletes and the restores write.
	err = h.editingRows(func(tx *sql.Tx) error {
		if err := checkUndoToken(tx, space.ID, &token); err != nil {
			return err
		}
		ids := make([]int, 0, len(token.Interventions))
		for _, inv := range token.Interventions {
			ids = append(ids, inv.ID)
		}
		if len(ids) > 0 {
			var err error
			removeFiles, err = dbpackage.DeleteInterventionsTx(tx, h.attachments(), ids)
			if err != nil {
				return err
			}
		}
		for _, eq := range token.Equipments {
			if sameReading(*eq.Before, eq.After) {
				continue // touched, not changed: nothing to put back
			}
			if err := hourmeter.RestoreUndo(tx, eq.ID, eq.Before.Hours, eq.Before.HoursUpdatedAt); err != nil {
				return err
			}
		}
		for _, task := range token.Tasks {
			if sameTaskState(*task.Before, task.After) {
				continue
			}
			reason, note, until, since, currentExpiryDate := task.Before.columns()
			if err := dbpackage.RestoreTaskStateTx(tx, task.ID, reason, note, until, since, currentExpiryDate); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		var outside *undoOutside
		switch {
		case errors.Is(err, errUndoMoved):
			return refuse(ctx, http.StatusConflict, errUndoMoved)
		case errors.As(err, &outside):
			return notFound(ctx, outside.refusal)
		case isRefusal(err):
			return answerInvalidTask(ctx, err)
		}
		return err
	}
	if removeFiles != nil {
		removeFiles()
	}
	return ctx.NoContent(http.StatusNoContent)
}

// checkUndoToken verifies the token against the current state, inside the
// transaction that would apply it: every named row is in the space of the
// path, no job was edited or deleted since, and no reading, set-aside or
// expiry date moved since the batch left it. A job gone since the batch was
// deleted: the server keeps nothing, so a missing row is a moved one. A job
// outside the space is a moved one too, so a foreign intervention id gets the
// same 409 as a deleted one; an equipment or task id outside gets the 404 of
// a row that does not exist. And on a row whose values the undo would put
// back, a job outside the token created after the batch refuses it: the values
// the batch left still match, but the before values would contradict that job.
func checkUndoToken(tx *sql.Tx, spaceID int64, token *undoToken) error {
	// maxJobID is the highest id the token names. Ids are AUTOINCREMENT and
	// one writer stores them at a time, so an intervention outside the token
	// with a higher id was created after the batch, and none fits between the
	// batch's own jobs. A token that names no job has no batch to be after:
	// any outside job on a restored row refuses.
	maxJobID := 0
	for _, want := range token.Interventions {
		var updatedAt time.Time
		var rowSpace sql.NullInt64
		err := tx.QueryRow(
			`SELECT i.updated_at, e.space_id FROM interventions i
			 LEFT JOIN equipments e ON e.id = i.equipment_id WHERE i.id = ?`, want.ID,
		).Scan(&updatedAt, &rowSpace)
		if errors.Is(err, sql.ErrNoRows) {
			return errUndoMoved
		}
		if err != nil {
			return err
		}
		if !rowSpace.Valid || rowSpace.Int64 != spaceID {
			return errUndoMoved
		}
		if !sameInstant(updatedAt, want.UpdatedAt) {
			return errUndoMoved
		}
		if want.ID > maxJobID {
			maxJobID = want.ID
		}
	}
	for _, want := range token.Equipments {
		eq, err := dbpackage.GetEquipmentTx(tx, want.ID)
		if errors.Is(err, sql.ErrNoRows) {
			return &undoOutside{errEquipmentRowNotFound}
		}
		if err != nil {
			return err
		}
		if eq.SpaceID != spaceID {
			return &undoOutside{errEquipmentRowNotFound}
		}
		// validateUndoToken has refused a missing before, so it is here.
		if want.Before.Hours != nil && !eq.TracksHours {
			return hourmeter.ErrNotTracked
		}
		if !sameReading(readingOf(eq), want.After) {
			return errUndoMoved
		}
		if !sameReading(*want.Before, want.After) {
			if later, err := laterJobOn(tx, "equipment_id", want.ID, maxJobID); err != nil {
				return err
			} else if later {
				return errUndoMoved
			}
		}
	}
	for _, want := range token.Tasks {
		task, err := dbpackage.GetTask(tx, want.ID)
		if errors.Is(err, sql.ErrNoRows) {
			return &undoOutside{errTaskRowNotFound}
		}
		if err != nil {
			return err
		}
		taskSpace, err := equipmentSpace(tx, task.EquipmentID)
		if errors.Is(err, sql.ErrNoRows) || (err == nil && taskSpace != spaceID) {
			return &undoOutside{errTaskRowNotFound}
		}
		if err != nil {
			return err
		}
		if want.Before.CurrentExpiryDate != nil && !task.IsExpiry() {
			return refusal("current_expiry_date is only for expiry tasks")
		}
		if !sameTaskState(taskStateOf(task), want.After) {
			return errUndoMoved
		}
		if !sameTaskState(*want.Before, want.After) {
			if later, err := laterJobOn(tx, "task_id", want.ID, maxJobID); err != nil {
				return err
			} else if later {
				return errUndoMoved
			}
		}
	}
	return nil
}

// laterJobOn reports whether an intervention created after the batch exists on
// the row the column names: its id is higher than every job the token names
// (maxJobID, 0 when the token names none, so any job there counts). The column
// is a fixed name chosen by the caller, never a client value.
func laterJobOn(tx *sql.Tx, column string, rowID, maxJobID int) (bool, error) {
	var one int
	err := tx.QueryRow(
		`SELECT 1 FROM interventions WHERE `+column+` = ? AND id > ? LIMIT 1`, rowID, maxJobID,
	).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

// validateUndoToken checks the values the token would write back against the
// rules of the routes that may set them (doc/data-model.md, "Logging several
// jobs": a client could send other values than it received, but only ones it
// may already set through the other routes). The after values are only
// compared, never written, so they are not checked. A value that was valid
// when the batch ran stays restorable, an until now past included: only a
// since or a freshness in the future is refused, and it never was valid. What
// needs the row itself — the task's kind, the equipment's hour tracking — is
// checked in checkUndoToken, inside the transaction. An explicit null reading
// with a null freshness stays accepted: it clears what the batch raised; a
// freshness beside a null reading is refused, as no route writes that pair. now is the request clock,
// for the date rules; a freshness is compared on time.Now() because the
// hourmeter package writes it on that clock, to the sub-second, where now is
// only to the second.
func validateUndoToken(token *undoToken, now time.Time) error {
	utc := now.UTC()
	today := time.Date(utc.Year(), utc.Month(), utc.Day(), 0, 0, 0, 0, time.UTC)
	for _, eq := range token.Equipments {
		if eq.Before == nil {
			return refusal("before is required")
		}
		before := eq.Before
		if before.Hours == nil && before.HoursUpdatedAt != nil {
			// No route sets a freshness beside a null reading: they are
			// written together, so a forged token must not either. An
			// explicit null reading with a null freshness stays accepted.
			return refusal("hours_updated_at requires a reading")
		}
		if before.Hours != nil {
			if before.HoursUpdatedAt == nil {
				return refusal("hours_updated_at is required with a reading")
			}
			if err := hourmeter.CheckReading(*before.Hours); err != nil {
				return err
			}
		}
		if before.HoursUpdatedAt != nil && before.HoursUpdatedAt.After(time.Now()) {
			return refusal("hours_updated_at cannot be in the future")
		}
	}
	for _, task := range token.Tasks {
		if task.Before == nil {
			return refusal("before is required")
		}
		before := task.Before
		if sa := before.SetAside; sa != nil {
			if !isAsideReason(sa.Reason) {
				return refusal("reason must be professional, part, moment or other")
			}
			if sa.Reason == models.AsideReasonOther && strings.TrimSpace(sa.Note) == "" {
				return errAsideNoteRequired
			}
			if utf8.RuneCountInString(sa.Note) > maxAsideNoteLength {
				return errAsideNoteTooLong
			}
			if !isCalendarDate(sa.Since) {
				return refusal("since must be a YYYY-MM-DD date")
			}
			sinceDate, _ := time.Parse("2006-01-02", sa.Since)
			if sinceDate.After(today) {
				return errAsideSinceFuture
			}
			if sa.Until != nil && !isCalendarDate(*sa.Until) {
				return refusal("until must be a YYYY-MM-DD date")
			}
		}
		if d := before.CurrentExpiryDate; d != nil && !isCalendarDate(*d) {
			return refusal("current_expiry_date must be a YYYY-MM-DD date")
		}
	}
	return nil
}
