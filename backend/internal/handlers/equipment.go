package handlers

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/apierror"
	dbpackage "github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/hourmeter"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

func (h *Handler) ListEquipments(ctx echo.Context, slug string) error {
	space, ok, err := h.pathSpace(ctx, slug)
	if !ok {
		return err
	}
	equipments, err := dbpackage.ListEquipments(h.DB, space.ID)
	if err != nil {
		return err
	}
	h.attachEquipmentPhotos(equipments)
	return ctx.JSON(200, equipments)
}

func (h *Handler) CreateEquipment(ctx echo.Context, slug string) error {
	space, ok, err := h.pathSpace(ctx, slug)
	if !ok {
		return err
	}
	input := new(models.Equipment)
	if err := ctx.Bind(input); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}

	// Checked before the equipment is stored so that a rejected request
	// creates nothing.
	if requireName(&input.Name) != nil {
		return refuse(ctx, 400, errNameRequired)
	}
	if err := checkInputHours(input); err != nil {
		return hourMeterError(ctx, err)
	}
	if refused, err := h.checkEquipmentGroup(ctx, space.ID, input.GroupID); refused {
		return err
	}
	if err := checkCommissioning(input); err != nil {
		return refuse(ctx, 400, err)
	}
	if err := checkDecommissioning(input, time.Now()); err != nil {
		return refuse(ctx, 400, err)
	}

	equipment := equipmentMetadata(input)
	if err := dbpackage.CreateEquipment(h.DB, space, equipment); err != nil {
		return answerStaleReference(ctx, err)
	}

	if equipment.TracksHours {
		if err := hourmeter.TurnOn(h.DB, equipment, input.Hours); err != nil {
			return hourMeterError(ctx, err)
		}
	}

	h.attachEquipmentPhoto(equipment)
	return ctx.JSON(201, equipment)
}

func (h *Handler) GetEquipment(ctx echo.Context, id int) error {
	equipment, ok, err := h.loadEquipment(ctx, id)
	if !ok {
		return err
	}
	h.attachEquipmentPhoto(equipment)
	return ctx.JSON(200, equipment)
}

// UpdateEquipment edits equipment metadata. It leaves the hour-meter reading
// and its freshness alone (the request's hours is ignored, though a negative
// one is refused), except when the
// request turns the hour-meter on: hours is then the initial reading.
func (h *Handler) UpdateEquipment(ctx echo.Context, id int) error {
	input := new(models.Equipment)
	if err := ctx.Bind(input); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}

	h.rowEdits.Lock()
	defer h.rowEdits.Unlock()
	existing, ok, err := h.loadEquipment(ctx, id)
	if !ok {
		return err
	}
	return h.editEquipment(ctx, existing, input)
}

// PatchEquipment changes the fields the request sends and keeps the others,
// by the rules of UpdateEquipment. The row is read, completed and written
// under the lock that every edit takes, so that no edit is lost to another.
func (h *Handler) PatchEquipment(ctx echo.Context, id int) error {
	changes, ok, err := readChanges(ctx)
	if !ok {
		return err
	}
	// An empty reading or switch is no value: it changes nothing.
	for _, field := range []string{"hours", "tracks_hours"} {
		if changes[field] == nil {
			delete(changes, field)
		}
	}

	h.rowEdits.Lock()
	defer h.rowEdits.Unlock()
	existing, ok, err := h.loadEquipment(ctx, id)
	if !ok {
		return err
	}
	if _, reading := changes["hours"]; reading && (existing.TracksHours || changes["tracks_hours"] != true) {
		return ctx.JSON(400, map[string]string{"error": "hours is only the first reading of an hour-meter being turned on: nothing was changed. A later reading is raised or confirmed on its own, and a wrong one is corrected in the app.", "code": readingNotFirstCode})
	}

	current := *existing
	// The reading kept from an earlier tracking is not sent back: it would be
	// taken as a new one, and dated today.
	current.Hours = nil
	input := new(models.Equipment)
	if err := overlay(current, changes, input); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}
	return h.editEquipment(ctx, existing, input)
}

// editEquipment checks and stores the metadata of an equipment that exists.
// The caller holds h.rowEdits.
func (h *Handler) editEquipment(ctx echo.Context, existing *models.Equipment, input *models.Equipment) error {
	id := existing.ID
	if requireName(&input.Name) != nil {
		return refuse(ctx, 400, errNameRequired)
	}
	if err := checkInputHours(input); err != nil {
		return hourMeterError(ctx, err)
	}
	if refused, err := h.checkEquipmentGroup(ctx, existing.SpaceID, input.GroupID); refused {
		return err
	}
	if err := checkCommissioning(input); err != nil {
		return refuse(ctx, 400, err)
	}
	if err := checkDecommissioning(input, time.Now()); err != nil {
		return refuse(ctx, 400, err)
	}

	// Recorded before the metadata so that a rejected reading changes nothing.
	if input.TracksHours && !existing.TracksHours {
		if err := hourmeter.TurnOn(h.DB, existing, input.Hours); err != nil {
			return hourMeterError(ctx, err)
		}
	}

	equipment := equipmentMetadata(input)
	equipment.ID = id
	if err := dbpackage.UpdateEquipment(h.DB, existing.SpaceID, equipment); err != nil {
		return answerStaleReference(ctx, err)
	}

	updated, err := dbpackage.GetEquipment(h.DB, id)
	if err != nil {
		return err
	}
	h.attachEquipmentPhoto(updated)
	return ctx.JSON(200, updated)
}

// UpdateEquipmentHours records an explicit hour-meter reading ("Update hours"
// or "Same hours"). The value must be >= the current one, and hours_updated_at
// is refreshed even when the value is unchanged, so the user can dismiss the
// Dashboard freshness reminder when the equipment simply has not run.
func (h *Handler) UpdateEquipmentHours(ctx echo.Context, id int) error {
	// A pointer, so that a body without hours is refused instead of read as 0.
	var input struct {
		Hours *float64 `json:"hours"`
	}
	if err := ctx.Bind(&input); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}
	if input.Hours == nil {
		return ctx.JSON(400, map[string]string{"error": "hours is required"})
	}

	existing, ok, err := h.loadEquipment(ctx, id)
	if !ok {
		return err
	}
	if err := hourmeter.Confirm(h.DB, existing, *input.Hours); err != nil {
		return hourMeterError(ctx, err)
	}

	h.attachEquipmentPhoto(existing)
	return ctx.JSON(200, existing)
}

// CorrectEquipmentHours is "Correct reading": it sets the reading the user
// confirms, lower included, and refreshes its freshness. It is the only path
// that can lower the reading (doc/data-model.md, "Correct reading").
func (h *Handler) CorrectEquipmentHours(ctx echo.Context, id int) error {
	// A pointer, so that a body without hours is refused instead of read as 0.
	var input struct {
		Hours *float64 `json:"hours"`
	}
	if err := ctx.Bind(&input); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}
	if input.Hours == nil {
		return ctx.JSON(400, map[string]string{"error": "hours is required"})
	}

	existing, ok, err := h.loadEquipment(ctx, id)
	if !ok {
		return err
	}
	if err := hourmeter.Correct(h.DB, existing, *input.Hours); err != nil {
		return hourMeterError(ctx, err)
	}

	h.attachEquipmentPhoto(existing)
	return ctx.JSON(200, existing)
}

func (h *Handler) DeleteEquipment(ctx echo.Context, id int) error {
	if _, ok, err := h.loadEquipment(ctx, id); !ok {
		return err
	}
	if err := dbpackage.DeleteEquipment(h.DB, h.attachments(), id); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return refuse(ctx, 404, errEquipmentRowNotFound)
		}
		return err
	}
	return ctx.NoContent(204)
}

// equipmentMetadata copies the fields a create or edit request sets directly.
// The hour-meter reading and its freshness are left out on purpose: only the
// hourmeter package changes them.
func equipmentMetadata(in *models.Equipment) *models.Equipment {
	return &models.Equipment{
		Name:             in.Name,
		Description:      in.Description,
		CommissionedAt:   in.CommissionedAt,
		DecommissionedAt: in.DecommissionedAt,
		Icon:             in.Icon,
		GroupID:          in.GroupID,
		TracksHours:      in.TracksHours,
	}
}

// checkEquipmentGroup refuses a group_id that names no existing group of the
// space (a group of another space is no group there), and
// answers the refusal itself: the handler returns the error with it when
// refused is true (nil once the 400 is written, or the failure that is no
// refusal, a 500). A group that exists, or none, is allowed.
func (h *Handler) checkEquipmentGroup(ctx echo.Context, spaceID int64, groupID *int) (refused bool, err error) {
	if groupID == nil {
		return false, nil
	}
	group, err := dbpackage.GetGroup(h.DB, *groupID)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && group.SpaceID != spaceID) {
		return true, refuse(ctx, 400, errGroupNotFound)
	}
	if err != nil {
		return true, err
	}
	return false, nil
}

// earliestZone is the earliest timezone on Earth. The API does not know the
// user's timezone, so a date is in the future only once it is after today
// there: the user's today is never refused.
var earliestZone = time.FixedZone("UTC+14", 14*60*60)

// latestAcceptedDate is the latest date a request may carry: today in the
// earliest timezone, as midnight UTC so it compares with a parsed YYYY-MM-DD
// date.
func latestAcceptedDate(now time.Time) time.Time {
	n := now.In(earliestZone)
	return time.Date(n.Year(), n.Month(), n.Day(), 0, 0, 0, 0, time.UTC)
}

var errNameRequired = apierror.New(generated.ErrorCodeNameRequired, "Name is required", nil)

// requireName trims the name of an equipment or a task and refuses an empty
// one (doc/data-model.md).
func requireName(name *string) error {
	*name = strings.TrimSpace(*name)
	if *name == "" {
		return refusal("Name is required")
	}
	return nil
}

// checkCommissioning checks a create or edit request's commissioning date. An
// empty one is none: it is cleared. Otherwise it must be a YYYY-MM-DD date.
func checkCommissioning(in *models.Equipment) error {
	if in.CommissionedAt != nil && *in.CommissionedAt == "" {
		in.CommissionedAt = nil
	}
	if in.CommissionedAt != nil && !isCalendarDate(*in.CommissionedAt) {
		return errors.New("commissioned_at must be a YYYY-MM-DD date")
	}
	return nil
}

var (
	errDecommissioningFuture = apierror.New(generated.ErrorCodeDecommissioningFuture,
		"Decommissioning date cannot be in the future", nil)
	errDecommissioningBeforeCommissioning = apierror.New(generated.ErrorCodeDecommissioningBeforeCommissioning,
		"Decommissioning date cannot be before the commissioning date", nil)
)

// checkDecommissioning checks a create or edit request's decommissioning
// date (doc/data-model.md, "Decommissioning"). An empty one is none: it is
// cleared, so the equipment is in service. Otherwise it must be a YYYY-MM-DD
// date, not in the future, and not before the commissioning date when there
// is one. checkCommissioning has checked that one.
func checkDecommissioning(in *models.Equipment, now time.Time) error {
	if in.DecommissionedAt != nil && *in.DecommissionedAt == "" {
		in.DecommissionedAt = nil
	}
	if in.DecommissionedAt == nil {
		return nil
	}
	decommissioned, err := time.Parse("2006-01-02", *in.DecommissionedAt)
	if err != nil {
		return errors.New("Decommissioning date must be a YYYY-MM-DD date")
	}
	if decommissioned.After(latestAcceptedDate(now)) {
		return errDecommissioningFuture
	}
	if in.CommissionedAt != nil {
		if commissioned, err := time.Parse("2006-01-02", *in.CommissionedAt); err == nil && decommissioned.Before(commissioned) {
			return errDecommissioningBeforeCommissioning
		}
	}
	return nil
}

// checkInputHours refuses a negative hours in a create or edit request, even
// when the request does not turn the hour-meter on and the value would be
// ignored.
func checkInputHours(in *models.Equipment) error {
	if in.Hours == nil {
		return nil
	}
	return hourmeter.CheckReading(*in.Hours)
}

// readingLowerCode is the code of a reading refused as lower than the current
// one, which the MCP server explains to an agent.
const readingLowerCode = "reading_lower"

// readingNotFirstCode names the refusal of a reading sent with the metadata of
// an equipment whose hour-meter is already on.
const readingNotFirstCode = "reading_not_first"

// hourMeterError answers an hourmeter error: a broken hour-meter rule is a
// bad request with its reason, anything else a server error.
func hourMeterError(ctx echo.Context, err error) error {
	if errors.Is(err, hourmeter.ErrBackwards) {
		return ctx.JSON(400, map[string]string{"error": err.Error(), "code": readingLowerCode})
	}
	if errors.Is(err, hourmeter.ErrNotTracked) ||
		errors.Is(err, hourmeter.ErrNegative) {
		return refuse(ctx, 400, err)
	}
	return err
}
