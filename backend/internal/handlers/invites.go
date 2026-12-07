package handlers

import (
	"errors"
	"net/http"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

func (h *Handler) ListInvites(ctx echo.Context) error {
	if _, ok, err := requireAdmin(ctx); !ok {
		return err
	}
	list, err := db.ListInvites(h.DB, h.now())
	if err != nil {
		return err
	}
	out := make([]generated.Invite, 0, len(list))
	for _, i := range list {
		out = append(out, generated.Invite{
			Id:        int(i.ID),
			CreatedBy: i.CreatedBy,
			CreatedAt: i.CreatedAt,
			ExpiresAt: i.ExpiresAt,
		})
	}
	return ctx.JSON(http.StatusOK, out)
}

func (h *Handler) CreateInvite(ctx echo.Context) error {
	admin, ok, err := requireAdmin(ctx)
	if !ok {
		return err
	}
	id, token, expiresAt, err := db.CreateInvite(h.DB, admin.Account.ID, h.now())
	if err != nil {
		return err
	}
	return ctx.JSON(http.StatusCreated, generated.CreatedInvite{Id: int(id), Token: token, ExpiresAt: expiresAt})
}

func (h *Handler) DeleteInvite(ctx echo.Context, id int) error {
	if _, ok, err := requireAdmin(ctx); !ok {
		return err
	}
	if err := db.CancelInvite(h.DB, int64(id), h.now()); errors.Is(err, db.ErrInviteInvalid) {
		return ctx.JSON(http.StatusNotFound, errorBody("No such pending invite."))
	} else if err != nil {
		return err
	}
	return ctx.NoContent(http.StatusNoContent)
}

// inviteInvalid is the answer to a token that names no pending invite.
const inviteInvalid = "This invite has expired or was already used. Ask the person who sent it for a new one."

func (h *Handler) LookupInvite(ctx echo.Context) error {
	var in generated.InviteLookupRequest
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	reservation, waiting, err := h.reserveLinkAttempt(ctx)
	if waiting {
		return err
	}
	_, ok, err := db.FindInvite(h.DB, in.Token, h.now())
	if err != nil {
		h.linkValid(reservation) // nothing was checked: nothing counts
		return err
	}
	if !ok {
		return ctx.JSON(http.StatusNotFound, errorBody(inviteInvalid))
	}
	h.linkValid(reservation)
	return ctx.JSON(http.StatusOK, struct{}{})
}

func (h *Handler) UseInvite(ctx echo.Context) error {
	return ctx.NoContent(http.StatusNotImplemented)
}

var _ generated.ServerInterface = (*Handler)(nil)
