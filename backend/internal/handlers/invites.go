package handlers

import (
	"net/http"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

func (h *Handler) ListInvites(ctx echo.Context) error {
	return ctx.NoContent(http.StatusNotImplemented)
}

func (h *Handler) CreateInvite(ctx echo.Context) error {
	return ctx.NoContent(http.StatusNotImplemented)
}

func (h *Handler) DeleteInvite(ctx echo.Context, id int) error {
	return ctx.NoContent(http.StatusNotImplemented)
}

func (h *Handler) LookupInvite(ctx echo.Context) error {
	return ctx.NoContent(http.StatusNotImplemented)
}

func (h *Handler) UseInvite(ctx echo.Context) error {
	return ctx.NoContent(http.StatusNotImplemented)
}

var _ generated.ServerInterface = (*Handler)(nil)
