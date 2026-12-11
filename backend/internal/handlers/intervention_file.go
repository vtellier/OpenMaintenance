package handlers

import (
	"fmt"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/attachments"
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

func (h *Handler) GetInterventionFile(ctx echo.Context, id int, filename string) error {
	extendWriteDeadline(ctx)
	photos, ok, err := h.photosOf(ctx, id)
	if !ok {
		return err
	}
	return h.serveAttachment(ctx, photos, filename)
}

func (h *Handler) DeleteInterventionFile(ctx echo.Context, id int, filename string) error {
	photos, ok, err := h.photosOf(ctx, id)
	if !ok {
		return err
	}
	return h.deleteAttachment(ctx, photos, filename)
}
