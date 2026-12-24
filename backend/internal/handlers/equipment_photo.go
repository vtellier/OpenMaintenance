package handlers

import (
	"fmt"
	"strings"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/attachments"
)

// equipmentPhotoURL is the URL an equipment's photo is served under.
func equipmentPhotoURL(equipmentID int) string {
	return fmt.Sprintf("/api/equipments/%d/photo/", equipmentID)
}

// errPhotoNotOnEquipment is the answer to a PUT whose "from" names anything
// else than a photo of this equipment (doc/file-storage.md, "Equipment
// photo").
const errPhotoNotOnEquipment = "Photo not found on this equipment"

// PutEquipmentPhoto sets the equipment's photo, replacing the one there is
// (doc/file-storage.md, "Equipment photo"): an upload, as the "file" part of
// a multipart form, or a copy of one of the equipment's task or intervention
// photos, named by a JSON body's "from". It answers the File.
func (h *Handler) PutEquipmentPhoto(ctx echo.Context, id int) error {
	extendUploadDeadlines(ctx)
	if _, ok, err := h.loadEquipment(ctx, id); !ok {
		return err
	}
	if strings.HasPrefix(ctx.Request().Header.Get(echo.HeaderContentType), "multipart/form-data") {
		return h.putEquipmentPhotoUpload(ctx, id)
	}
	// A body that is not an upload names no photo to copy yet.
	return ctx.JSON(400, errorBody(errPhotoNotOnEquipment))
}

// putEquipmentPhotoUpload stores the form's "file" part as the equipment's
// photo, replacing the one there is.
func (h *Handler) putEquipmentPhotoUpload(ctx echo.Context, id int) error {
	fileHeader, err := ctx.FormFile("file")
	if err != nil {
		return uploadReadError(ctx, attachments.EquipmentPhoto, err)
	}
	src, err := fileHeader.Open()
	if err != nil {
		return err
	}
	defer src.Close()

	a, err := h.attachments().Put(attachments.EquipmentPhotoOwner(id), fileHeader.Filename, fileHeader.Size, src)
	if err != nil {
		return attachmentError(ctx, err)
	}
	return ctx.JSON(200, fileInfo(equipmentPhotoURL(id), a))
}

func (h *Handler) GetEquipmentPhoto(ctx echo.Context, id int, filename string) error {
	extendWriteDeadline(ctx)
	if _, ok, err := h.loadEquipment(ctx, id); !ok {
		return err
	}
	return h.serveAttachment(ctx, attachments.EquipmentPhotoOwner(id), filename)
}

// DeleteEquipmentPhoto removes the equipment's photo and answers 204, also
// when it has none.
func (h *Handler) DeleteEquipmentPhoto(ctx echo.Context, id int) error {
	if _, ok, err := h.loadEquipment(ctx, id); !ok {
		return err
	}
	if err := h.attachments().DeleteOwner(attachments.EquipmentPhotoOwner(id)); err != nil {
		return attachmentError(ctx, err)
	}
	return ctx.NoContent(204)
}
