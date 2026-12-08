package handlers

import (
	"net/http"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

func (h *Handler) ListSpaceInvites(ctx echo.Context, slug generated.SpaceSlug) error {
	_, space, ok, err := h.ownedSpace(ctx, slug)
	if !ok {
		return err
	}
	list, err := db.ListSpaceInvites(h.DB, space.ID, h.now())
	if err != nil {
		return err
	}
	return ctx.JSON(http.StatusOK, inviteList(list))
}

func (h *Handler) CreateSpaceInvite(ctx echo.Context, slug generated.SpaceSlug) error {
	use, space, ok, err := h.ownedSpace(ctx, slug)
	if !ok {
		return err
	}
	id, token, expiresAt, err := db.CreateSpaceInvite(h.DB, use.Account.ID, space.ID, h.now())
	if err != nil {
		return err
	}
	return ctx.JSON(http.StatusCreated, generated.CreatedInvite{Id: int(id), Token: token, ExpiresAt: expiresAt})
}

func (h *Handler) JoinSpaceByInvite(ctx echo.Context) error {
	return ctx.NoContent(http.StatusNotImplemented)
}
