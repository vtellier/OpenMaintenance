package handlers

import (
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/attachments"
	dbpackage "github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/hourmeter"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// interventionJSON is an intervention as the API still carries it: its date a
// timestamp, while the model and the database hold a plain YYYY-MM-DD date.
// In, the date is the UTC date of the instant; out, it is midnight UTC of the
// date. The outer Date field shadows the embedded one in the JSON. Slice 3 of
// #72 makes the API carry the plain date and removes this type.
type interventionJSON struct {
	models.Intervention
	Date time.Time `json:"date"`
}

// model returns the intervention to store, its date the UTC date of the
// instant received.
func (b interventionJSON) model() *models.Intervention {
	intervention := b.Intervention
	intervention.Date = b.Date.UTC().Format(time.DateOnly)
	return &intervention
}

func toInterventionJSON(intervention models.Intervention) interventionJSON {
	date, _ := time.Parse(time.DateOnly, intervention.Date)
	return interventionJSON{Intervention: intervention, Date: date}
}

func toInterventionsJSON(interventions []models.Intervention) []interventionJSON {
	out := make([]interventionJSON, len(interventions))
	for i, intervention := range interventions {
		out[i] = toInterventionJSON(intervention)
	}
	return out
}

func (h *Handler) ListInterventions(ctx echo.Context, slug string) error {
	space, ok, err := h.pathSpace(ctx, slug)
	if !ok {
		return err
	}
	interventions, err := dbpackage.ListInterventions(h.DB, space.ID)
	if err != nil {
		return err
	}
	h.attachPhotoCounts(space.ID, interventions)
	return ctx.JSON(200, toInterventionsJSON(interventions))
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
	h.attachPhotoCounts(spaceID, interventions)
	return ctx.JSON(200, toInterventionsJSON(interventions))
}

// attachPhotoCounts fills the PhotoCount of each intervention, all in the
// space spaceID, from a single grouped query over that space's photos,
// leaving counts at zero if the lookup fails.
func (h *Handler) attachPhotoCounts(spaceID int64, interventions []models.Intervention) {
	counts, err := h.attachments().CountByOwner(attachments.Photo, spaceID)
	if err != nil {
		return
	}
	for i := range interventions {
		interventions[i].PhotoCount = counts[interventions[i].ID]
	}
}

func (h *Handler) CreateIntervention(ctx echo.Context, slug string) error {
	space, ok, err := h.pathSpace(ctx, slug)
	if !ok {
		return err
	}
	var body interventionJSON
	if err := ctx.Bind(&body); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}

	if err := validateIntervention(body); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}
	intervention := body.model()

	if err := validateForTask(h.DB, space.ID, intervention); err != nil {
		return answerInvalidTask(ctx, err)
	}

	if err := h.checkInterventionEquipment(space.ID, intervention); err != nil {
		return answerInvalidTask(ctx, err)
	}

	// The intervention and the reading it raises are stored together, or not
	// at all, so retrying a failed log cannot duplicate it.
	err = dbpackage.InTx(h.DB, func(tx *sql.Tx) error {
		if err := dbpackage.CreateInterventionTx(tx, space.ID, intervention); err != nil {
			return err
		}
		return hourmeter.RecordIntervention(tx, intervention)
	})
	if err != nil {
		return answerStaleReference(ctx, err)
	}

	return ctx.JSON(201, toInterventionJSON(*intervention))
}

func (h *Handler) GetIntervention(ctx echo.Context, id int) error {
	intervention, _, ok, err := h.loadIntervention(ctx, id)
	if !ok {
		return err
	}
	if n, err := h.attachments().Count(attachments.Photo, id); err == nil {
		intervention.PhotoCount = n
	}
	return ctx.JSON(200, toInterventionJSON(*intervention))
}

func (h *Handler) UpdateIntervention(ctx echo.Context, id int) error {
	var body interventionJSON
	if err := ctx.Bind(&body); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}
	intervention := body.model()
	intervention.ID = id

	before, spaceID, ok, err := h.loadIntervention(ctx, id)
	if !ok {
		return err
	}

	if err := validateIntervention(body); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}

	if err := validateForTask(h.DB, spaceID, intervention); err != nil {
		return answerInvalidTask(ctx, err)
	}

	if err := h.checkInterventionEquipment(spaceID, intervention); err != nil {
		return answerInvalidTask(ctx, err)
	}

	if err := h.saveIntervention(spaceID, before, intervention); err != nil {
		if errors.Is(err, hourmeter.ErrEquipmentNotFound) {
			// Deleted since the check above.
			return ctx.JSON(400, map[string]string{"error": errEquipmentNotFound})
		}
		if errors.Is(err, sql.ErrNoRows) {
			// Deleted since the lookup above.
			return ctx.JSON(404, map[string]string{"error": "Intervention not found"})
		}
		return answerStaleReference(ctx, err)
	}

	return ctx.JSON(200, toInterventionJSON(*intervention))
}

func (h *Handler) DeleteIntervention(ctx echo.Context, id int) error {
	if _, _, ok, err := h.loadIntervention(ctx, id); !ok {
		return err
	}
	if err := dbpackage.DeleteIntervention(h.DB, h.attachments(), id); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ctx.JSON(404, map[string]string{"error": "Intervention not found"})
		}
		return err
	}
	return ctx.NoContent(204)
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

func validateIntervention(body interventionJSON) error {
	intervention := body.Intervention
	if body.Date.After(time.Now()) {
		return fmt.Errorf("intervention date cannot be in the future")
	}
	if intervention.HoursAt != nil {
		if err := hourmeter.CheckReading(*intervention.HoursAt); err != nil {
			return err
		}
	}
	if intervention.TaskID == nil {
		if intervention.EquipmentID == nil {
			return fmt.Errorf("equipment_id is required for exceptional interventions")
		}
		if intervention.ExceptionalLabel == nil || *intervention.ExceptionalLabel == "" {
			return fmt.Errorf("exceptional_label is required for exceptional interventions")
		}
	}
	return nil
}

// checkInterventionEquipment refuses an exceptional intervention whose
// equipment_id matches no equipment. A standard intervention takes its
// equipment from its task, which validateForTask has checked. Like
// validateTask, it returns a refusal for the client's mistake, any other error
// being a failure of the server.
func (h *Handler) checkInterventionEquipment(spaceID int64, intervention *models.Intervention) error {
	if intervention.TaskID != nil || intervention.EquipmentID == nil {
		return nil
	}
	equipment, err := dbpackage.GetEquipment(h.DB, *intervention.EquipmentID)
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
// none.
func validateForTask(db *sql.DB, spaceID int64, intervention *models.Intervention) error {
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
