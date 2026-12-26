package handlers

import (
	"fmt"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/attachments"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// documentsURL is the URL an equipment's documents are served under.
func documentsURL(equipmentID int) string {
	return fmt.Sprintf("/api/equipments/%d/files/", equipmentID)
}

func (h *Handler) ListEquipmentFiles(ctx echo.Context, equipmentId int) error {
	if _, ok, err := h.loadEquipment(ctx, equipmentId); !ok {
		return err
	}

	list, err := h.attachments().List(attachments.EquipmentDocuments(equipmentId))
	if err != nil {
		return err
	}

	files := make([]generated.FileInfo, 0, len(list))
	for _, a := range list {
		files = append(files, fileInfo(documentsURL(equipmentId), a))
	}
	return ctx.JSON(200, files)
}

func (h *Handler) UploadEquipmentFile(ctx echo.Context, equipmentId int) error {
	extendUploadDeadlines(ctx)
	if _, ok, err := h.loadEquipment(ctx, equipmentId); !ok {
		return err
	}

	fileHeader, err := ctx.FormFile("file")
	if err != nil {
		return uploadReadError(ctx, attachments.Document, err)
	}
	src, err := fileHeader.Open()
	if err != nil {
		return err
	}
	defer src.Close()

	a, err := h.attachments().Add(attachments.EquipmentDocuments(equipmentId),
		fileHeader.Filename, fileHeader.Size, src, nil)
	if err != nil {
		return attachmentError(ctx, err)
	}
	return ctx.JSON(201, fileInfo(documentsURL(equipmentId), a))
}

func (h *Handler) GetEquipmentFile(ctx echo.Context, equipmentId int, filename string, params generated.GetEquipmentFileParams) error {
	extendWriteDeadline(ctx)
	if _, ok, err := h.loadEquipment(ctx, equipmentId); !ok {
		return err
	}
	return h.serveDocument(ctx, attachments.EquipmentDocuments(equipmentId), filename, params.View)
}

func (h *Handler) DeleteEquipmentFile(ctx echo.Context, equipmentId int, filename string) error {
	if _, ok, err := h.loadEquipment(ctx, equipmentId); !ok {
		return err
	}
	if err := h.attachments().Delete(attachments.EquipmentDocuments(equipmentId), filename); err != nil {
		return attachmentError(ctx, err)
	}
	return ctx.NoContent(204)
}
