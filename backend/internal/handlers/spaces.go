package handlers

import (
	"net/http"

	"github.com/labstack/echo/v4"
)

func notYet(ctx echo.Context) error { return ctx.NoContent(http.StatusNotImplemented) }

func (h *Handler) ListSpaces(ctx echo.Context) error                     { return notYet(ctx) }
func (h *Handler) CreateSpace(ctx echo.Context) error                    { return notYet(ctx) }
func (h *Handler) UpdateSpace(ctx echo.Context, slug string) error       { return notYet(ctx) }
func (h *Handler) DeleteSpace(ctx echo.Context, slug string) error       { return notYet(ctx) }
func (h *Handler) ListSpaceMembers(ctx echo.Context, slug string) error { return notYet(ctx) }
func (h *Handler) SetSpaceMemberRole(ctx echo.Context, slug string, username string) error {
	return notYet(ctx)
}
func (h *Handler) RemoveSpaceMember(ctx echo.Context, slug string, username string) error {
	return notYet(ctx)
}
