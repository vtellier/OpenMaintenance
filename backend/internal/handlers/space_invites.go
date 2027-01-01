package handlers

import (
	"errors"
	"net/http"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/apierror"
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
		return answerStaleReference(ctx, err)
	}
	return ctx.JSON(http.StatusCreated, generated.CreatedInvite{Id: int(id), Token: token, ExpiresAt: expiresAt})
}

// errAdminsInvite is the answer to a signed-in account that joins with the
// admin's invite: it creates an account.
var errAdminsInvite = apierror.New(generated.ErrorCodeInviteCreatesAccount, "This invite creates an account: sign out to use it.", nil)

const alreadyMember = "You are already a member of this space."

func (h *Handler) JoinSpaceByInvite(ctx echo.Context) error {
	use, ok, err := requireAccount(ctx)
	if !ok {
		return err
	}
	var in generated.InviteLookupRequest
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	reservation, waiting, err := h.reserveLinkAttempt(ctx)
	if waiting {
		return err
	}
	now := h.now()
	found, ok, err := db.FindInvite(h.DB, in.Token, now)
	if err != nil {
		h.linkValid(reservation) // nothing was checked: nothing counts
		return err
	}
	if !ok {
		return refuse(ctx, http.StatusNotFound, errInviteExpired)
	}
	h.linkValid(reservation)
	if found.Space == nil {
		return refuse(ctx, http.StatusNotFound, errAdminsInvite)
	}
	joined, err := db.JoinInvite(h.DB, found.ID, use.Account.ID, now)
	switch {
	case errors.Is(err, db.ErrAlreadyMember):
		return ctx.JSON(http.StatusConflict, generated.AlreadyMemberResponse{
			Error: alreadyMember, Code: generated.AlreadyMemberResponseCodeAlreadyMember, Slug: found.Space.Slug,
		})
	case errors.Is(err, db.ErrInviteInvalid):
		// Used up since it was looked up: the token was not valid after all.
		h.linkFailed(ctx, now)
		return refuse(ctx, http.StatusNotFound, errInviteExpired)
	case err != nil:
		return err
	}
	// The answer of joining is slug, name, role, with no drawing
	// (doc/spaces.md, the routes table).
	body := spaceBody(joined)
	body.Drawing = nil
	return ctx.JSON(http.StatusOK, body)
}
