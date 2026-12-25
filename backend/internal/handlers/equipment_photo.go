package handlers

import (
	"errors"
	"fmt"
	"log"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/attachments"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// equipmentPhotoURL is the URL an equipment's photo is served under.
func equipmentPhotoURL(equipmentID int) string {
	return fmt.Sprintf("/api/equipments/%d/photo/", equipmentID)
}

// attachEquipmentPhoto fills the Photo of an equipment answer, leaving it
// absent when the equipment has none (doc/data-model.md, "Visual identity").
func (h *Handler) attachEquipmentPhoto(equipment *models.Equipment) {
	list, err := h.attachments().List(attachments.EquipmentPhotoOwner(equipment.ID))
	if err != nil {
		log.Printf("list the photo of equipment %d: %v", equipment.ID, err)
		return
	}
	if len(list) == 0 {
		return
	}
	f := modelFile(equipmentPhotoURL(equipment.ID), list[0])
	equipment.Photo = &f
}

// attachEquipmentPhotos fills the Photo of each equipment's answer, in one
// query whatever the number of equipments (doc/data-model.md, "Visual
// identity"). An equipment has one photo at most (equipment_id is unique).
func (h *Handler) attachEquipmentPhotos(equipments []models.Equipment) {
	ids := make([]int, 0, len(equipments))
	for i := range equipments {
		ids = append(ids, equipments[i].ID)
	}
	photos, err := h.attachments().ListByOwners(attachments.EquipmentPhoto, ids)
	if err != nil {
		log.Printf("list the equipment photos: %v", err)
		return
	}
	byOwner := make(map[int]attachments.Attachment, len(photos))
	for _, p := range photos {
		byOwner[p.OwnerID] = p.Attachment
	}
	for i := range equipments {
		a, ok := byOwner[equipments[i].ID]
		if !ok {
			continue
		}
		f := modelFile(equipmentPhotoURL(equipments[i].ID), a)
		equipments[i].Photo = &f
	}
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
	return h.putEquipmentPhotoFrom(ctx, id)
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

// putEquipmentPhotoFrom copies one of the equipment's task or intervention
// photos, named by the JSON body's "from", as the equipment's photo.
func (h *Handler) putEquipmentPhotoFrom(ctx echo.Context, id int) error {
	var in struct {
		From string `json:"from"`
	}
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(400, errorBody(errPhotoNotOnEquipment))
	}
	source, name, ok := h.photoSourceOf(id, in.From)
	if !ok {
		return ctx.JSON(400, errorBody(errPhotoNotOnEquipment))
	}
	a, err := h.attachments().PutFrom(source, name, attachments.EquipmentPhotoOwner(id))
	if errors.Is(err, attachments.ErrNotFound) {
		return ctx.JSON(400, errorBody(errPhotoNotOnEquipment))
	}
	if err != nil {
		return attachmentError(ctx, err)
	}
	return ctx.JSON(200, fileInfo(equipmentPhotoURL(id), a))
}

// The URLs of a task's and of an intervention's photos, whose File.url a
// "from" carries. Only the path is read, so a relative or an absolute URL
// both do; the host is never fetched.
var (
	taskPhotoURL         = regexp.MustCompile(`^/api/tasks/(\d+)/files/([^/]+)$`)
	interventionPhotoURL = regexp.MustCompile(`^/api/interventions/(\d+)/files/([^/]+)$`)
)

// photoSourceOf resolves the URL of one of the equipment's photos — a task's
// or an intervention's — to the owner and stored name the attachments module
// needs. It reports false for anything else: a photo of another equipment, a
// document, a malformed URL, a row that does not exist.
func (h *Handler) photoSourceOf(equipmentID int, rawURL string) (attachments.Owner, string, bool) {
	u, err := url.Parse(rawURL)
	if err != nil {
		return attachments.Owner{}, "", false
	}
	if m := taskPhotoURL.FindStringSubmatch(u.Path); m != nil {
		taskID, err := strconv.Atoi(m[1])
		if err != nil {
			return attachments.Owner{}, "", false
		}
		task, err := db.GetTask(h.DB, taskID)
		if err != nil || task.EquipmentID != equipmentID {
			return attachments.Owner{}, "", false
		}
		return attachments.TaskPhotos(equipmentID, taskID), m[2], true
	}
	if m := interventionPhotoURL.FindStringSubmatch(u.Path); m != nil {
		invID, err := strconv.Atoi(m[1])
		if err != nil {
			return attachments.Owner{}, "", false
		}
		inv, err := db.GetIntervention(h.DB, invID)
		if err != nil || inv.EquipmentID == nil || *inv.EquipmentID != equipmentID {
			return attachments.Owner{}, "", false
		}
		return attachments.InterventionPhotos(equipmentID, invID), m[2], true
	}
	return attachments.Owner{}, "", false
}

func (h *Handler) GetEquipmentPhoto(ctx echo.Context, id int, filename string, params generated.GetEquipmentPhotoParams) error {
	extendWriteDeadline(ctx)
	if _, ok, err := h.loadEquipment(ctx, id); !ok {
		return err
	}
	return h.servePhoto(ctx, attachments.EquipmentPhotoOwner(id), filename, sizeParam(params.Size))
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
