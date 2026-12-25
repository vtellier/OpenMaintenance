package handlers

import (
	"fmt"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/attachments"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// taskPhotosOf names the photos of a task. Photos are addressed by task id
// alone; the equipment is needed only for where their bytes are kept. It
// reports false, having answered 404, when the task is missing or outside the
// caller's spaces; the caller returns the error it gives.
func (h *Handler) taskPhotosOf(ctx echo.Context, taskID int) (attachments.Owner, bool, error) {
	task, _, ok, err := h.loadTask(ctx, taskID)
	if !ok {
		return attachments.Owner{}, false, err
	}
	return attachments.TaskPhotos(task.EquipmentID, taskID), true, nil
}

// taskPhotosURL is the URL a task's photos are served under.
func taskPhotosURL(taskID int) string {
	return fmt.Sprintf("/api/tasks/%d/files/", taskID)
}

func (h *Handler) ListTaskFiles(ctx echo.Context, id int) error {
	photos, ok, err := h.taskPhotosOf(ctx, id)
	if !ok {
		return err
	}
	return h.listAttachments(ctx, photos, taskPhotosURL(id))
}

func (h *Handler) UploadTaskFile(ctx echo.Context, id int) error {
	extendUploadDeadlines(ctx)
	photos, ok, err := h.taskPhotosOf(ctx, id)
	if !ok {
		return err
	}
	return h.uploadAttachment(ctx, photos, attachments.TaskPhoto, taskPhotosURL(id))
}

func (h *Handler) GetTaskFile(ctx echo.Context, id int, filename string, params generated.GetTaskFileParams) error {
	extendWriteDeadline(ctx)
	photos, ok, err := h.taskPhotosOf(ctx, id)
	if !ok {
		return err
	}
	return h.servePhoto(ctx, photos, filename, sizeParam(params.Size))
}

func (h *Handler) DeleteTaskFile(ctx echo.Context, id int, filename string) error {
	photos, ok, err := h.taskPhotosOf(ctx, id)
	if !ok {
		return err
	}
	return h.deleteAttachment(ctx, photos, filename)
}
