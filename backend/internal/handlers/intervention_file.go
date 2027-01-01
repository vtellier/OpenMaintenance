package handlers

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/attachments"
	dbpackage "github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// photosOf names the photos of an intervention. Photos are addressed by
// intervention id alone; the equipment is needed only for where their bytes
// are kept. It reports false, having answered 404, when the intervention is
// missing, has no owning equipment (issue #92) or is outside the caller's
// spaces; the caller returns the error it gives.
func (h *Handler) photosOf(ctx echo.Context, interventionID int) (attachments.Owner, bool, error) {
	inv, _, ok, err := h.loadIntervention(ctx, interventionID)
	if !ok {
		return attachments.Owner{}, false, err
	}
	return attachments.InterventionPhotos(*inv.EquipmentID, interventionID), true, nil
}

// photosURL is the URL an intervention's photos are served under. It does not
// depend on the equipment, so it survives the intervention moving.
func photosURL(interventionID int) string {
	return fmt.Sprintf("/api/interventions/%d/files/", interventionID)
}

func (h *Handler) ListInterventionFiles(ctx echo.Context, id int) error {
	photos, ok, err := h.photosOf(ctx, id)
	if !ok {
		return err
	}
	return h.listAttachments(ctx, photos, photosURL(id))
}

func (h *Handler) UploadInterventionFile(ctx echo.Context, id int) error {
	extendUploadDeadlines(ctx)
	photos, ok, err := h.photosOf(ctx, id)
	if !ok {
		return err
	}
	return h.uploadAttachment(ctx, photos, attachments.Photo, photosURL(id))
}

func (h *Handler) GetInterventionFile(ctx echo.Context, id int, filename string, params generated.GetInterventionFileParams) error {
	extendWriteDeadline(ctx)
	photos, ok, err := h.photosOf(ctx, id)
	if !ok {
		return err
	}
	return h.servePhoto(ctx, photos, filename, sizeParam(params.Size))
}

func (h *Handler) DeleteInterventionFile(ctx echo.Context, id int, filename string) error {
	photos, ok, err := h.photosOf(ctx, id)
	if !ok {
		return err
	}
	return h.deleteAttachment(ctx, photos, filename)
}

// maxCopyTargets is the most interventions one photo copy names (doc/
// file-storage.md, "One photo on several interventions").
const maxCopyTargets = 50

// errCopyTargetNotFound refuses a copy target that does not exist, has no
// owning equipment or is outside the source's space: the answer a row that
// does not exist gets (doc/file-storage.md, "One photo on several
// interventions").
var errCopyTargetNotFound = apierror.New(generated.ErrorCodeInterventionNotFound, "intervention not found", nil)

// CopyInterventionFile copies one photo, sent once, to the other jobs of a
// batch log (doc/file-storage.md, "One photo on several interventions"): the
// body names the interventions to copy it to, and the answer is the created
// Files, in that order. Each intervention has its own file, so deleting one
// changes nothing for the others. All the targets must be in the source's
// space, 50 at most; if one copy fails, none is kept.
func (h *Handler) CopyInterventionFile(ctx echo.Context, id int, filename string) error {
	inv, spaceID, ok, err := h.loadIntervention(ctx, id)
	if !ok {
		return err
	}
	var in struct {
		InterventionIDs []int `json:"intervention_ids"`
	}
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, map[string]string{"error": err.Error()})
	}
	if len(in.InterventionIDs) > maxCopyTargets {
		return ctx.JSON(http.StatusBadRequest, map[string]string{"error": fmt.Sprintf("intervention_ids must list at most %d interventions", maxCopyTargets)})
	}

	// Each target must exist and be in the source's space, before anything
	// is copied: a refused target refuses the whole copy.
	targets := make([]attachments.Owner, 0, len(in.InterventionIDs))
	for _, targetID := range in.InterventionIDs {
		owner, err := h.copyTarget(spaceID, targetID)
		if errors.Is(err, errCopyTargetNotFound) {
			return refuse(ctx, http.StatusBadRequest, errCopyTargetNotFound)
		}
		if err != nil {
			return err
		}
		targets = append(targets, owner)
	}

	copied, err := h.attachments().Copy(attachments.InterventionPhotos(*inv.EquipmentID, id), filename, targets)
	if err != nil {
		return attachmentError(ctx, err)
	}
	files := make([]generated.FileInfo, 0, len(copied))
	for i, a := range copied {
		files = append(files, fileInfo(photosURL(in.InterventionIDs[i]), a))
	}
	return ctx.JSON(http.StatusCreated, files)
}

// copyTarget names the photos of the intervention a copy targets. It answers
// errCopyTargetNotFound when the intervention does not exist, has no owning
// equipment (issue #92) or is outside the source's space; any other error is
// a failure of the server.
func (h *Handler) copyTarget(spaceID int64, id int) (attachments.Owner, error) {
	inv, err := dbpackage.GetIntervention(h.DB, id)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && inv.EquipmentID == nil) {
		return attachments.Owner{}, errCopyTargetNotFound
	}
	if err != nil {
		return attachments.Owner{}, err
	}
	targetSpace, err := equipmentSpace(h.DB, *inv.EquipmentID)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && targetSpace != spaceID) {
		return attachments.Owner{}, errCopyTargetNotFound
	}
	if err != nil {
		return attachments.Owner{}, err
	}
	return attachments.InterventionPhotos(*inv.EquipmentID, id), nil
}
