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
	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/attachments"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// equipmentPhotoURL is the URL an equipment's photo is served under.
func equipmentPhotoURL(equipmentID int) string {
	return fmt.Sprintf("/api/equipments/%d/photo/", equipmentID)
}

// attachEquipmentPhoto fills the Photo of an equipment answer with its main
// photo, leaving it absent when it has none (doc/data-model.md, "Visual
// identity").
func (h *Handler) attachEquipmentPhoto(equipment *models.Equipment) {
	one := []models.Equipment{*equipment}
	h.attachEquipmentPhotos(one)
	equipment.Photo = one[0].Photo
}

// attachEquipmentPhotos fills the Photo of each equipment's answer with its
// main photo, in one query whatever the number of equipments.
func (h *Handler) attachEquipmentPhotos(equipments []models.Equipment) {
	ids := make([]int, 0, len(equipments))
	for i := range equipments {
		ids = append(ids, equipments[i].ID)
	}
	photos, err := h.attachments().MainPhotos(ids)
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
// photos").
var errPhotoNotOnEquipment = apierror.New(generated.ErrorCodePhotoNotOnEquipment, "Photo not found on this equipment", nil)

// PutEquipmentPhoto sets the equipment's main photo (doc/file-storage.md,
// "Equipment photos"): an upload, as the "file" part of a multipart form, or,
// named by a JSON body's "from", one of the equipment's own photos or a copy
// of one of its task or intervention photos. Nothing is deleted. It answers
// the File.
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

// putEquipmentPhotoUpload stores the form's "file" part as one more photo of
// the equipment's own, and makes it the main one.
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

	a, err := h.attachments().AddMain(attachments.EquipmentPhotoOwner(id), fileHeader.Filename, fileHeader.Size, src)
	if err != nil {
		return attachmentError(ctx, err)
	}
	return ctx.JSON(200, fileInfo(equipmentPhotoURL(id), a))
}

// putEquipmentPhotoFrom makes the photo named by the JSON body's "from" the
// main one: one of the equipment's own, or a copy of one of its task or
// intervention photos.
func (h *Handler) putEquipmentPhotoFrom(ctx echo.Context, id int) error {
	var in struct {
		From string `json:"from"`
	}
	if err := ctx.Bind(&in); err != nil {
		return refuse(ctx, 400, errPhotoNotOnEquipment)
	}
	source, name, ok := h.photoSourceOf(id, in.From)
	if !ok {
		return refuse(ctx, 400, errPhotoNotOnEquipment)
	}
	a, err := h.attachments().SetMainFrom(source, name, attachments.EquipmentPhotoOwner(id))
	if errors.Is(err, attachments.ErrNotFound) {
		return refuse(ctx, 400, errPhotoNotOnEquipment)
	}
	if err != nil {
		return attachmentError(ctx, err)
	}
	return ctx.JSON(200, fileInfo(equipmentPhotoURL(id), a))
}

// The URLs of an equipment's own photos and of a task's and an intervention's
// ones, whose File.url a "from" carries. Only the path is read, so a relative
// or an absolute URL both do; the host is never fetched.
var (
	ownPhotoURL          = regexp.MustCompile(`^/api/equipments/(\d+)/photo/([^/]+)$`)
	taskPhotoURL         = regexp.MustCompile(`^/api/tasks/(\d+)/files/([^/]+)$`)
	interventionPhotoURL = regexp.MustCompile(`^/api/interventions/(\d+)/files/([^/]+)$`)
)

// photoSourceOf resolves the URL of one of the equipment's photos — its own,
// a task's or an intervention's — to the owner and stored name the attachments
// module needs. It reports false for anything else: a photo of another equipment, a
// document, a malformed URL, a row that does not exist.
func (h *Handler) photoSourceOf(equipmentID int, rawURL string) (attachments.Owner, string, bool) {
	u, err := url.Parse(rawURL)
	if err != nil {
		return attachments.Owner{}, "", false
	}
	if m := ownPhotoURL.FindStringSubmatch(u.Path); m != nil {
		if m[1] != strconv.Itoa(equipmentID) {
			return attachments.Owner{}, "", false
		}
		return attachments.EquipmentPhotoOwner(equipmentID), m[2], true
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

// DeleteEquipmentPhoto stops using the equipment's main photo, keeping the
// photo, and answers 204, also when there is none.
func (h *Handler) DeleteEquipmentPhoto(ctx echo.Context, id int) error {
	if _, ok, err := h.loadEquipment(ctx, id); !ok {
		return err
	}
	if err := h.attachments().UnsetMain(attachments.EquipmentPhotoOwner(id)); err != nil {
		return attachmentError(ctx, err)
	}
	return ctx.NoContent(204)
}

// AddEquipmentPhoto uploads a photo of the equipment's own, added at the end;
// it becomes the main one when the equipment had none of its own.
func (h *Handler) AddEquipmentPhoto(ctx echo.Context, id int) error {
	extendUploadDeadlines(ctx)
	if _, ok, err := h.loadEquipment(ctx, id); !ok {
		return err
	}
	return h.uploadAttachment(ctx, attachments.EquipmentPhotoOwner(id), attachments.EquipmentPhoto, equipmentPhotoURL(id))
}

// errPhotosChanged is the answer to an order drawn up before the photos
// changed (doc/file-storage.md, "Equipment photos").
var errPhotosChanged = apierror.New(generated.ErrorCodePhotosChanged, "The photos have changed. Close and try again.", nil)

// OrderEquipmentPhotos sets the order of the equipment's own photos, and
// answers 204. An order that does not name each of them exactly once answers
// 409 and stores nothing.
func (h *Handler) OrderEquipmentPhotos(ctx echo.Context, id int) error {
	if _, ok, err := h.loadEquipment(ctx, id); !ok {
		return err
	}
	var in generated.OrderEquipmentPhotosJSONRequestBody
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(400, errorBody("invalid request body"))
	}
	err := h.attachments().Reorder(attachments.EquipmentPhotoOwner(id), in.Names)
	if errors.Is(err, attachments.ErrOrderOutdated) {
		return refuse(ctx, 409, errPhotosChanged)
	}
	if err != nil {
		return err
	}
	return ctx.NoContent(204)
}

// DeleteEquipmentPhotoFile deletes one of the equipment's own photos, and
// answers 204. When it was the main one, another takes over (doc/
// file-storage.md, "Equipment photos").
func (h *Handler) DeleteEquipmentPhotoFile(ctx echo.Context, id int, filename string) error {
	if _, ok, err := h.loadEquipment(ctx, id); !ok {
		return err
	}
	return h.deleteAttachment(ctx, attachments.EquipmentPhotoOwner(id), filename)
}
