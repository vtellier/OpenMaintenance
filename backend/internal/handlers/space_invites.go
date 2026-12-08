package handlers

import (
	"net/http"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

func (h *Handler) ListSpaceInvites(ctx echo.Context, slug generated.SpaceSlug) error {
	return ctx.NoContent(http.StatusNotImplemented)
}

func (h *Handler) CreateSpaceInvite(ctx echo.Context, slug generated.SpaceSlug) error {
	return ctx.NoContent(http.StatusNotImplemented)
}

func (h *Handler) JoinSpaceByInvite(ctx echo.Context) error {
	return ctx.NoContent(http.StatusNotImplemented)
}
