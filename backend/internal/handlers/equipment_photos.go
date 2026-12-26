package handlers

import (
	"sort"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/attachments"
	dbpackage "github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// ListEquipmentPhotos answers all the photos of an equipment — its own in
// their order, then its tasks' and its interventions' newest first — each a
// File with its source and whether it is the main photo (doc/file-storage.md,
// "All the photos of an equipment"). The photos are
// read in one query per kind; a photo whose file is gone stays in the list,
// flagged missing, as any list of Files does.
func (h *Handler) ListEquipmentPhotos(ctx echo.Context, id int) error {
	equipment, ok, err := h.loadEquipment(ctx, id)
	if !ok {
		return err
	}
	tasks, err := dbpackage.ListTasksByEquipment(h.DB, id)
	if err != nil {
		return err
	}
	interventions, err := dbpackage.ListInterventionsByEquipment(h.DB, id)
	if err != nil {
		return err
	}

	// The sources the photos come from: a task's name, a one-off repair's
	// label, an intervention's date.
	taskIDs := make([]int, 0, len(tasks))
	taskName := make(map[int]string, len(tasks))
	for _, task := range tasks {
		taskIDs = append(taskIDs, task.ID)
		taskName[task.ID] = task.Name
	}
	interventionIDs := make([]int, 0, len(interventions))
	interventionSource := make(map[int]models.PhotoSource, len(interventions))
	for _, inv := range interventions {
		interventionIDs = append(interventionIDs, inv.ID)
		source := models.PhotoSource{Type: "intervention", ID: inv.ID, Date: inv.Date}
		if inv.TaskID != nil {
			source.Name = taskName[*inv.TaskID]
		} else if inv.ExceptionalLabel != nil {
			source.Name = *inv.ExceptionalLabel
		}
		interventionSource[inv.ID] = source
	}

	own, err := h.attachments().List(attachments.EquipmentPhotoOwner(id))
	if err != nil {
		return err
	}
	taskPhotos, err := h.attachments().ListByOwners(attachments.TaskPhoto, taskIDs)
	if err != nil {
		return err
	}
	interventionPhotos, err := h.attachments().ListByOwners(attachments.Photo, interventionIDs)
	if err != nil {
		return err
	}

	photos := make([]models.SourcedFile, 0, len(own)+len(taskPhotos)+len(interventionPhotos))
	for _, a := range own {
		photos = append(photos, models.SourcedFile{
			File:   modelFile(equipmentPhotoURL(id), a),
			Source: models.PhotoSource{Type: "equipment", ID: id, Name: equipment.Name},
			Main:   a.Main,
		})
	}
	for _, a := range taskPhotos {
		photos = append(photos, models.SourcedFile{
			File:   modelFile(taskPhotosURL(a.OwnerID), a.Attachment),
			Source: models.PhotoSource{Type: "task", ID: a.OwnerID, Name: taskName[a.OwnerID]},
		})
	}
	for _, a := range interventionPhotos {
		photos = append(photos, models.SourcedFile{
			File:   modelFile(photosURL(a.OwnerID), a.Attachment),
			Source: interventionSource[a.OwnerID],
		})
	}

	// The equipment's own keep their order; the others are newest first.
	others := photos[len(own):]
	sort.SliceStable(others, func(i, j int) bool {
		return others[i].UploadedAt.After(others[j].UploadedAt)
	})
	return ctx.JSON(200, photos)
}
