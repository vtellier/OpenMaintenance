package handlers

import (
	"database/sql"
	"errors"
	"fmt"
	"log"
	"slices"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/attachments"
	dbpackage "github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/hourmeter"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

func (h *Handler) ListInterventions(ctx echo.Context, slug string) error {
	space, ok, err := h.pathSpace(ctx, slug)
	if !ok {
		return err
	}
	interventions, err := dbpackage.ListInterventions(h.DB, space.ID)
	if err != nil {
		return err
	}
	h.attachInterventionPhotos(space.ID, interventions)
	return ctx.JSON(200, interventions)
}

func (h *Handler) ListInterventionsByTask(ctx echo.Context, taskId int) error {
	_, spaceID, ok, err := h.loadTask(ctx, taskId)
	if !ok {
		return err
	}
	interventions, err := dbpackage.ListInterventionsByTask(h.DB, taskId)
	if err != nil {
		return err
	}
	h.attachInterventionPhotos(spaceID, interventions)
	return ctx.JSON(200, interventions)
}

// attachInterventionPhotos fills the PhotoCount and PhotoURL of each
// intervention, all in the space spaceID: the counts from a single grouped
// query over that space's photos, the URLs from one query over the photos of
// the interventions listed (the oldest one whose file is there,
// doc/data-model.md). Both stay at zero and absent when their lookup fails.
func (h *Handler) attachInterventionPhotos(spaceID int64, interventions []models.Intervention) {
	counts, err := h.attachments().CountByOwner(attachments.Photo, spaceID)
	if err != nil {
		log.Printf("count the photos of the interventions of space %d: %v", spaceID, err)
	} else {
		for i := range interventions {
			interventions[i].PhotoCount = counts[interventions[i].ID]
		}
	}

	ids := make([]int, 0, len(interventions))
	for _, inv := range interventions {
		ids = append(ids, inv.ID)
	}
	first, err := h.attachments().FirstPresentByOwner(attachments.Photo, ids)
	if err != nil {
		log.Printf("find the first photo of the interventions of space %d: %v", spaceID, err)
		return
	}
	for i := range interventions {
		interventions[i].PhotoURL = ""
		if name, ok := first[interventions[i].ID]; ok {
			interventions[i].PhotoURL = photosURL(interventions[i].ID) + name
		}
	}
}

// attachInterventionPhoto fills the PhotoCount and PhotoURL of one
// intervention, leaving them at zero and absent when the lookups fail. It
// clears what a request body may have bound: an answer carries the stored
// truth, never the body's.
func (h *Handler) attachInterventionPhoto(intervention *models.Intervention) {
	intervention.PhotoCount = 0
	intervention.PhotoURL = ""
	if n, err := h.attachments().Count(attachments.Photo, intervention.ID); err == nil {
		intervention.PhotoCount = n
	}
	first, err := h.attachments().FirstPresentByOwner(attachments.Photo, []int{intervention.ID})
	if err != nil {
		log.Printf("find the first photo of intervention %d: %v", intervention.ID, err)
		return
	}
	if name, ok := first[intervention.ID]; ok {
		intervention.PhotoURL = photosURL(intervention.ID) + name
	}
}

func (h *Handler) CreateIntervention(ctx echo.Context, slug string) error {
	space, ok, err := h.pathSpace(ctx, slug)
	if !ok {
		return err
	}
	intervention := new(models.Intervention)
	if err := ctx.Bind(intervention); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}

	if err := validateIntervention(intervention, h.now()); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}

	// A log clears the expiry date of the part it replaces: an edit of that
	// task, read before and written after, would bring it back.
	h.rowEdits.Lock()
	defer h.rowEdits.Unlock()

	if err := validateReplacement(intervention); err != nil {
		return answerInvalidTask(ctx, err)
	}

	if err := validateForTask(h.DB, space.ID, intervention); err != nil {
		return answerInvalidTask(ctx, err)
	}

	if err := checkInterventionEquipment(h.DB, space.ID, intervention); err != nil {
		return answerInvalidTask(ctx, err)
	}

	if err := h.checkReplacedMeter(intervention); err != nil {
		return answerInvalidTask(ctx, err)
	}

	// The intervention and the reading it raises are stored together, or not
	// at all, so retrying a failed log cannot duplicate it.
	err = dbpackage.InTx(h.DB, func(tx *sql.Tx) error {
		if err := dbpackage.CreateInterventionTx(tx, space.ID, intervention); err != nil {
			return err
		}
		if err := hourmeter.CheckCounterPeriods(tx, nil, intervention); err != nil {
			return err
		}
		return hourmeter.RecordIntervention(tx, intervention)
	})
	if err != nil {
		return answerRefusedSave(ctx, err)
	}

	// A new intervention has no photo, whatever the body says.
	intervention.PhotoCount = 0
	intervention.PhotoURL = ""

	return ctx.JSON(201, intervention)
}

// maxBatchJobs is the most jobs one batch logs (doc/data-model.md, "Logging
// several jobs").
const maxBatchJobs = 50

// batchJobRefusal is a job of a batch refused at index: the batch answers 400
// with the reason and the job's place in the list, from 0, and stores nothing.
type batchJobRefusal struct {
	index  int
	reason string
}

func (e *batchJobRefusal) Error() string { return e.reason }

// refuseBatchJob wraps the error of the job at index as the batch's refusal:
// a refusal the single route answers with 400 keeps its reason and gains the
// job's index; any other error stays a server failure, answered as the single
// route answers it.
func refuseBatchJob(index int, err error) error {
	var r refusal
	var outside hourmeter.PeriodError
	switch {
	case errors.As(err, &r):
		return &batchJobRefusal{index, r.Error()}
	case errors.As(err, &outside):
		return &batchJobRefusal{index, outside.Error()}
	case errors.Is(err, dbpackage.ErrTaskNotInSpace):
		return &batchJobRefusal{index, errTaskNotFound}
	case errors.Is(err, dbpackage.ErrEquipmentNotInSpace):
		return &batchJobRefusal{index, errEquipmentNotFound}
	case errors.Is(err, dbpackage.ErrGroupNotInSpace):
		return &batchJobRefusal{index, errGroupNotFound}
	}
	return err
}

// CreateInterventionBatch logs a day's work in one request, all or nothing
// (doc/data-model.md, "Logging several jobs"): each job is checked by the
// rules of the single route, in the list's order, and all are stored in one
// transaction, with their effects on readings, expiry dates and set-aside. An
// hour-meter replacement is refused: it is logged on its own, through the
// single route.
func (h *Handler) CreateInterventionBatch(ctx echo.Context, slug string) error {
	space, ok, err := h.pathSpace(ctx, slug)
	if !ok {
		return err
	}
	var in struct {
		Interventions        []models.Intervention `json:"interventions"`
		RefuseOtherEquipment bool                  `json:"refuse_other_equipment"`
	}
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}
	if len(in.Interventions) < 1 || len(in.Interventions) > maxBatchJobs {
		return ctx.JSON(400, map[string]string{"error": fmt.Sprintf("interventions must list 1 to %d jobs", maxBatchJobs)})
	}

	// Each job is checked and stored in the list's order, inside the one
	// transaction: the first refusal rolls back every job, and the answer
	// names the refused one. The capture snapshots what each job touches
	// before its side effects, so the answer can carry the undo token. The
	// transaction takes the write lock first (db.InWriteTx): it reads before
	// it writes.
	capture := newUndoCapture()
	var undo undoToken
	err = h.editingRows(func(tx *sql.Tx) error {
		for i := range in.Interventions {
			job := &in.Interventions[i]
			if err := validateIntervention(job, h.now()); err != nil {
				return &batchJobRefusal{i, err.Error()}
			}
			if job.MeterStart != nil {
				return &batchJobRefusal{i, "Log an hour-meter replacement on its own"}
			}
			asked := job.EquipmentID
			if err := validateForTask(tx, space.ID, job); err != nil {
				return refuseBatchJob(i, err)
			}
			// The task's equipment has overwritten the one sent.
			if in.RefuseOtherEquipment && asked != nil && *asked != *job.EquipmentID {
				return &batchJobRefusal{i, errTaskEquipmentChanged}
			}
			if err := checkInterventionEquipment(tx, space.ID, job); err != nil {
				return refuseBatchJob(i, err)
			}
			if err := capture.touch(tx, job); err != nil {
				return refuseBatchJob(i, err)
			}
			if err := dbpackage.CreateInterventionTx(tx, space.ID, job); err != nil {
				return refuseBatchJob(i, err)
			}
			if err := hourmeter.CheckCounterPeriods(tx, nil, job); err != nil {
				return refuseBatchJob(i, err)
			}
			if err := hourmeter.RecordIntervention(tx, job); err != nil {
				return refuseBatchJob(i, err)
			}
		}
		var err error
		undo, err = capture.token(tx, in.Interventions)
		return err
	})
	if err != nil {
		var refused *batchJobRefusal
		if errors.As(err, &refused) {
			return ctx.JSON(400, map[string]any{"error": refused.reason, "index": refused.index})
		}
		if errors.Is(err, dbpackage.ErrSpaceNotFound) {
			return notFound(ctx, spaceNotFound)
		}
		return err
	}

	// A new intervention has no photo, whatever the body says.
	for i := range in.Interventions {
		in.Interventions[i].PhotoCount = 0
		in.Interventions[i].PhotoURL = ""
	}
	return ctx.JSON(201, struct {
		Interventions []models.Intervention `json:"interventions"`
		Undo          undoToken             `json:"undo"`
	}{Interventions: in.Interventions, Undo: undo})
}

// editingRows runs fn in a write transaction while holding rowEdits: it writes
// rows that an edit reads before it writes them. The lock is released before
// the answer is sent.
func (h *Handler) editingRows(fn func(tx *sql.Tx) error) error {
	h.rowEdits.Lock()
	defer h.rowEdits.Unlock()
	return dbpackage.InWriteTx(h.DB, fn)
}

func (h *Handler) GetIntervention(ctx echo.Context, id int) error {
	intervention, _, ok, err := h.loadIntervention(ctx, id)
	if !ok {
		return err
	}
	h.attachInterventionPhoto(intervention)
	return ctx.JSON(200, intervention)
}

func (h *Handler) UpdateIntervention(ctx echo.Context, id int) error {
	intervention := new(models.Intervention)
	if err := ctx.Bind(intervention); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}
	intervention.ID = id

	h.rowEdits.Lock()
	defer h.rowEdits.Unlock()
	before, spaceID, ok, err := h.loadIntervention(ctx, id)
	if !ok {
		return err
	}
	if ok, err := h.editIntervention(ctx, spaceID, before, intervention); !ok {
		return err
	}
	return ctx.JSON(200, intervention)
}

// patchedIntervention is what PATCH answers: the intervention, and the
// reading its change leaves in doubt.
type patchedIntervention struct {
	*models.Intervention
	ReadingInDoubt *equipmentReading `json:"reading_in_doubt,omitempty"`
	ReadingRaised  *equipmentReading `json:"reading_raised,omitempty"`
}

type equipmentReading struct {
	EquipmentID int     `json:"equipment_id"`
	Hours       float64 `json:"hours"`
}

const errTaskEquipmentChanged = "equipment_id of an intervention on a task is the task's: change task_id instead"

// PatchIntervention changes the fields the request sends and keeps the others,
// by the rules of UpdateIntervention, and says when the change leaves the
// equipment's reading in doubt, or raises it though the request sends nothing
// of the reading.
func (h *Handler) PatchIntervention(ctx echo.Context, id int) error {
	changes, ok, err := readChanges(ctx)
	if !ok {
		return err
	}

	h.rowEdits.Lock()
	defer h.rowEdits.Unlock()
	before, spaceID, ok, err := h.loadIntervention(ctx, id)
	if !ok {
		return err
	}
	intervention := new(models.Intervention)
	if err := overlay(before, changes, intervention); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}
	intervention.ID = id

	// An equipment_id that the task would overwrite is refused, not dropped.
	if _, sent := changes["equipment_id"]; sent && intervention.TaskID != nil {
		asked, probe := intervention.EquipmentID, *intervention
		// Any other fault of the intervention is answered below.
		if err := validateForTask(h.DB, spaceID, &probe); err == nil && (asked == nil || *asked != *probe.EquipmentID) {
			return ctx.JSON(400, map[string]string{"error": errTaskEquipmentChanged})
		}
	}

	// As in the app, an edit raises the reading from the hours_at it keeps. A
	// request that sends none of what says which reading, or whose, is told.
	var readingBefore *float64
	unrelated := before.EquipmentID != nil && !sendsAny(changes, "hours_at", "date", "task_id", "equipment_id")
	if unrelated {
		equipment, err := dbpackage.GetEquipment(h.DB, *before.EquipmentID)
		if err != nil {
			return err
		}
		readingBefore = equipment.Hours
	}

	if ok, err := h.editIntervention(ctx, spaceID, before, intervention); !ok {
		return err
	}
	answer := patchedIntervention{Intervention: intervention}
	if unrelated {
		// The change is stored: as below, a failure must not say it is not.
		if equipment, err := dbpackage.GetEquipment(h.DB, *before.EquipmentID); err != nil {
			log.Printf("read the reading left by intervention %d: %v", id, err)
		} else if equipment.Hours != nil && (readingBefore == nil || *equipment.Hours > *readingBefore) {
			answer.ReadingRaised = &equipmentReading{EquipmentID: equipment.ID, Hours: *equipment.Hours}
		}
	}
	answer.ReadingInDoubt = h.readingInDoubtAfter(before)
	return ctx.JSON(200, answer)
}

// sendsAny reports whether a PATCH sends one of the fields.
func sendsAny(changes map[string]any, fields ...string) bool {
	return slices.ContainsFunc(fields, func(field string) bool {
		_, sent := changes[field]
		return sent
	})
}

// editIntervention checks and stores the edit of before, in the space spaceID,
// and fills what the edit does not set. When it refuses, it has answered and ok
// is false. The caller holds h.rowEdits.
func (h *Handler) editIntervention(ctx echo.Context, spaceID int64, before, intervention *models.Intervention) (ok bool, err error) {
	if err := validateIntervention(intervention, h.now()); err != nil {
		return false, ctx.JSON(400, map[string]string{"error": err.Error()})
	}

	if err := validateReplacementEdit(before, intervention); err != nil {
		return false, answerInvalidTask(ctx, err)
	}

	if err := validateForTask(h.DB, spaceID, intervention); err != nil {
		return false, answerInvalidTask(ctx, err)
	}

	if err := checkInterventionEquipment(h.DB, spaceID, intervention); err != nil {
		return false, answerInvalidTask(ctx, err)
	}

	if err := h.saveIntervention(spaceID, before, intervention); err != nil {
		if errors.Is(err, hourmeter.ErrEquipmentNotFound) {
			// Deleted since the check above.
			return false, ctx.JSON(400, map[string]string{"error": errEquipmentNotFound})
		}
		if errors.Is(err, sql.ErrNoRows) {
			// Deleted since the lookup above.
			return false, ctx.JSON(404, map[string]string{"error": "Intervention not found"})
		}
		return false, answerRefusedSave(ctx, err)
	}

	// The answer is bound from the body: what the body does not set is filled
	// as a GET answers it.
	intervention.CreatedAt = before.CreatedAt
	h.attachInterventionPhoto(intervention)

	return true, nil
}

// deletedIntervention is what DELETE answers when asked to report: the reading
// the deletion leaves in doubt.
type deletedIntervention struct {
	ReadingInDoubt *equipmentReading `json:"reading_in_doubt,omitempty"`
}

func (h *Handler) DeleteIntervention(ctx echo.Context, id int, params generated.DeleteInterventionParams) error {
	// As PATCH does, so that the row compared is the row deleted.
	h.rowEdits.Lock()
	defer h.rowEdits.Unlock()
	before, _, ok, err := h.loadIntervention(ctx, id)
	if !ok {
		return err
	}
	if err := dbpackage.DeleteIntervention(h.DB, h.attachments(), id); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ctx.JSON(404, map[string]string{"error": "Intervention not found"})
		}
		return err
	}
	if params.ReportReadingInDoubt == nil || !*params.ReportReadingInDoubt {
		return ctx.NoContent(204)
	}
	return ctx.JSON(200, deletedIntervention{ReadingInDoubt: h.readingInDoubtAfter(before)})
}

// readingInDoubtAfter is the reading that the change of before leaves in doubt,
// or nil. The change is stored: a failure here must not say it is not.
func (h *Handler) readingInDoubtAfter(before *models.Intervention) *equipmentReading {
	hours, err := hourmeter.ReadingInDoubt(h.DB, before)
	if err != nil {
		log.Printf("check the reading left by intervention %d: %v", before.ID, err)
	}
	if hours == nil {
		return nil
	}
	return &equipmentReading{EquipmentID: *before.EquipmentID, Hours: *hours}
}

// saveIntervention saves an edited intervention with the hour-meter reading
// it raises, in one transaction. When the edit moves it to another equipment,
// its photos move with it, in that same transaction. before is the stored
// intervention, as read by the caller.
func (h *Handler) saveIntervention(spaceID int64, before, inv *models.Intervention) error {
	save := func(tx *sql.Tx) error {
		if err := dbpackage.UpdateInterventionTx(tx, spaceID, inv); err != nil {
			return err
		}
		if err := hourmeter.CheckCounterPeriods(tx, before, inv); err != nil {
			return err
		}
		return hourmeter.RecordIntervention(tx, inv)
	}

	if before.EquipmentID == nil || inv.EquipmentID == nil ||
		*before.EquipmentID == *inv.EquipmentID {
		return dbpackage.InTx(h.DB, save)
	}
	return h.attachments().Move(
		attachments.InterventionPhotos(*before.EquipmentID, inv.ID), *inv.EquipmentID, save,
	)
}

func validateIntervention(intervention *models.Intervention, now time.Time) error {
	date, err := time.Parse(time.DateOnly, intervention.Date)
	if err != nil {
		return fmt.Errorf("date must be a YYYY-MM-DD date")
	}
	if date.After(latestAcceptedDate(now)) {
		return fmt.Errorf("intervention date cannot be in the future")
	}
	if intervention.HoursAt != nil {
		if err := hourmeter.CheckReading(*intervention.HoursAt); err != nil {
			return err
		}
	}
	// An empty label is none. With a task_id there must be none: the two are
	// mutually exclusive.
	if intervention.ExceptionalLabel != nil && *intervention.ExceptionalLabel == "" {
		intervention.ExceptionalLabel = nil
	}
	if intervention.TaskID != nil && intervention.ExceptionalLabel != nil {
		return fmt.Errorf("exceptional_label is only for exceptional interventions")
	}
	if intervention.TaskID == nil {
		if intervention.EquipmentID == nil {
			return fmt.Errorf("equipment_id is required for exceptional interventions")
		}
		if intervention.ExceptionalLabel == nil {
			return fmt.Errorf("exceptional_label is required for exceptional interventions")
		}
	}
	return nil
}

// answerRefusedSave answers the error of a save: the 400 of a reading outside
// its counter period, else as answerStaleReference.
func answerRefusedSave(ctx echo.Context, err error) error {
	var outside hourmeter.PeriodError
	if errors.As(err, &outside) {
		return ctx.JSON(400, map[string]string{"error": outside.Error()})
	}
	return answerStaleReference(ctx, err)
}

// validateReplacement checks the fields of an hour-meter replacement, an
// intervention with a meter_start (doc/data-model.md, "Hour-meter
// replacement"). Any other intervention passes.
func validateReplacement(intervention *models.Intervention) error {
	switch {
	case intervention.MeterStart == nil:
		return nil
	case intervention.TaskID != nil:
		return refusal("An hour-meter replacement cannot be for a task")
	case intervention.HoursAt == nil:
		return refusal("An hour-meter replacement needs the old counter's last reading (hours_at)")
	case hourmeter.CheckReading(*intervention.MeterStart) != nil:
		return refusal(hourmeter.ErrNegative.Error())
	}
	return nil
}

// validateReplacementEdit checks an edit against the stored intervention: a
// replacement stays one, on its equipment, and no other intervention becomes
// one.
func validateReplacementEdit(before, intervention *models.Intervention) error {
	switch {
	case before.MeterStart == nil && intervention.MeterStart != nil:
		return refusal("Only an hour-meter replacement has a meter_start")
	case before.MeterStart != nil && intervention.MeterStart == nil:
		return refusal("meter_start is required for an hour-meter replacement")
	case before.MeterStart != nil && intervention.TaskID == nil && *intervention.EquipmentID != *before.EquipmentID:
		return refusal("An hour-meter replacement cannot be moved to another equipment")
	}
	return validateReplacement(intervention)
}

// checkReplacedMeter refuses a new hour-meter replacement on an equipment that
// does not track hours. The equipment is known to exist.
func (h *Handler) checkReplacedMeter(intervention *models.Intervention) error {
	if intervention.MeterStart == nil {
		return nil
	}
	equipment, err := dbpackage.GetEquipment(h.DB, *intervention.EquipmentID)
	if err != nil {
		return err
	}
	if !equipment.TracksHours {
		return refusal("An hour-meter replacement needs an equipment that tracks hours")
	}
	return nil
}

// checkInterventionEquipment refuses an exceptional intervention whose
// equipment_id matches no equipment. A standard intervention takes its
// equipment from its task, which validateForTask has checked. Like
// validateTask, it returns a refusal for the client's mistake, any other error
// being a failure of the server. It reads on its own or inside the caller's
// transaction, as a batch log's checks do.
func checkInterventionEquipment(db dbReader, spaceID int64, intervention *models.Intervention) error {
	if intervention.TaskID != nil || intervention.EquipmentID == nil {
		return nil
	}
	equipment, err := dbpackage.GetEquipment(db, *intervention.EquipmentID)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && equipment.SpaceID != spaceID) {
		return refusal(errEquipmentNotFound)
	}
	return err
}

// validateForTask checks what depends on the intervention's task, which must
// be in the space, and takes
// the equipment from it for a standard intervention. A standard intervention
// on an expiry task requires the expiry date of the part fitted, any date,
// past included; no other intervention has one. An empty expiry_date reads as
// none. It reads on its own or inside the caller's transaction, as a batch
// log's checks do.
func validateForTask(db dbReader, spaceID int64, intervention *models.Intervention) error {
	if intervention.ExpiryDate != nil && *intervention.ExpiryDate == "" {
		intervention.ExpiryDate = nil
	}

	isExpiryTask := false
	if intervention.TaskID != nil {
		task, err := dbpackage.GetTask(db, *intervention.TaskID)
		var taskSpace int64
		if err == nil {
			taskSpace, err = equipmentSpace(db, task.EquipmentID)
		}
		if errors.Is(err, sql.ErrNoRows) || (err == nil && taskSpace != spaceID) {
			return refusal(errTaskNotFound)
		}
		if err != nil {
			return err
		}
		intervention.EquipmentID = &task.EquipmentID
		isExpiryTask = task.IsExpiry()
	}

	switch {
	case isExpiryTask && intervention.ExpiryDate == nil:
		return refusal("expiry_date is required for an intervention on an expiry task")
	case isExpiryTask && !isCalendarDate(*intervention.ExpiryDate):
		return refusal("expiry_date must be a YYYY-MM-DD date")
	case !isExpiryTask && intervention.ExpiryDate != nil:
		return refusal("expiry_date is only for interventions on expiry tasks")
	}
	return nil
}
