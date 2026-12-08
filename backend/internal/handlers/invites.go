package handlers

import (
	"errors"
	"net/http"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/accounts"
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
	return ctx.JSON(http.StatusOK, inviteList(list))
}

func inviteList(list []db.InviteSummary) []generated.Invite {
	out := make([]generated.Invite, 0, len(list))
	for _, i := range list {
		out = append(out, generated.Invite{
			Id:        int(i.ID),
			CreatedBy: i.CreatedBy,
			CreatedAt: i.CreatedAt,
			ExpiresAt: i.ExpiresAt,
		})
	}
	return out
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
	found, ok, err := db.FindInvite(h.DB, in.Token, h.now())
	if err != nil {
		h.linkValid(reservation) // nothing was checked: nothing counts
		return err
	}
	if !ok {
		return ctx.JSON(http.StatusNotFound, errorBody(inviteInvalid))
	}
	h.linkValid(reservation)
	out := generated.InviteLookupResponse{}
	if found.Space != nil {
		out.SpaceName = &found.Space.Name
	}
	return ctx.JSON(http.StatusOK, out)
}

// usernameTakenCode is the code of a taken username in Use invite
// (doc/accounts.md).
const usernameTakenCode = "username_taken"

func (h *Handler) UseInvite(ctx echo.Context) error {
	if refused, err := h.refusePlainHTTP(ctx); refused {
		return err
	}
	var in generated.UseInviteRequest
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
		return ctx.JSON(http.StatusNotFound, errorBody(inviteInvalid))
	}
	h.linkValid(reservation)
	username, err := accounts.NormalizeUsername(in.Username)
	if err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody(err.Error()))
	}
	if err := accounts.ValidatePassword(username, in.Password); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody(err.Error()))
	}
	hash, err := accounts.HashPassword(in.Password)
	if errors.Is(err, accounts.ErrBusy) {
		return tooBusy(ctx)
	}
	if err != nil {
		return err
	}
	// The session this browser already had ends with the sign-in of the new account.
	var hadSession int64
	if use, signedIn := ctx.Get(signedInKey).(db.SessionUse); signedIn {
		hadSession = use.ID
	}
	token, expiresAt, err := db.UseInvite(h.DB, found.ID, username, hash, hadSession, now)
	if errors.Is(err, db.ErrUsernameTaken) {
		code := usernameTakenCode
		return ctx.JSON(http.StatusBadRequest, generated.ErrorResponse{Error: "This username is taken.", Code: &code})
	}
	if errors.Is(err, db.ErrInviteInvalid) {
		// Used up since it was looked up: the token was not valid after all.
		h.linkFailed(ctx, now)
		return ctx.JSON(http.StatusNotFound, errorBody(inviteInvalid))
	}
	if err != nil {
		return err
	}
	ctx.SetCookie(h.sessionCookie(ctx, token, expiresAt, now))
	return ctx.NoContent(http.StatusNoContent)
}

var _ generated.ServerInterface = (*Handler)(nil)
