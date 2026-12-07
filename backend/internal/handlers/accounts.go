package handlers

import (
	"errors"
	"net/http"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/accounts"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// requireAdmin returns the signed-in admin. Otherwise it has answered:
// 401 on an open instance (there is no account to act as) and 403 to an
// account that is not an admin. The admin flag comes from the database on
// every request, so a change takes effect on the account's next request.
func requireAdmin(ctx echo.Context) (admin db.SessionUse, ok bool, err error) {
	use, signedIn := ctx.Get(signedInKey).(db.SessionUse)
	if !signedIn {
		return db.SessionUse{}, false, ctx.JSON(http.StatusUnauthorized, errorBody("sign in required"))
	}
	if !use.Account.Admin {
		return db.SessionUse{}, false, ctx.JSON(http.StatusForbidden, errorBody(adminOnly))
	}
	return use, true, nil
}

func (h *Handler) ListAccounts(ctx echo.Context) error {
	if _, ok, err := requireAdmin(ctx); !ok {
		return err
	}
	list, err := db.ListAccounts(h.DB)
	if err != nil {
		return err
	}
	out := make([]generated.Account, 0, len(list))
	for _, a := range list {
		out = append(out, generated.Account{
			Username:    a.Username,
			Admin:       a.Admin,
			CreatedAt:   a.CreatedAt,
			LastSeenAt:  a.LastSeenAt,
			PasswordSet: a.PasswordSet,
		})
	}
	return ctx.JSON(http.StatusOK, out)
}

// ownAccount is the answer to an admin who acts on their own account: Change
// password and Sign out are the only ways (doc/accounts.md, Managing accounts).
const ownAccount = "You cannot do this to your own account."

const noSuchAccount = "No such account."

// target finds the account an admin route acts on: the username in the path,
// in any case. It has answered when ok is false: 404 for a username that
// names no account, 400 for the admin's own account.
func target(ctx echo.Context, admin db.SessionUse, username string) (name string, ok bool, err error) {
	name, nerr := accounts.NormalizeUsername(username)
	if nerr != nil {
		return "", false, ctx.JSON(http.StatusNotFound, errorBody(noSuchAccount))
	}
	if name == admin.Account.Username {
		return "", false, ctx.JSON(http.StatusBadRequest, errorBody(ownAccount))
	}
	return name, true, nil
}

// answerAccountError answers the errors of the account changes that are not
// a 500.
func answerAccountError(ctx echo.Context, err error) error {
	switch {
	case errors.Is(err, db.ErrAccountNotFound):
		return ctx.JSON(http.StatusNotFound, errorBody(noSuchAccount))
	case errors.Is(err, db.ErrLastAdmin):
		return ctx.JSON(http.StatusConflict, errorBody(err.Error()))
	}
	return err
}

func (h *Handler) SetAccountAdmin(ctx echo.Context, username string) error {
	admin, ok, err := requireAdmin(ctx)
	if !ok {
		return err
	}
	name, ok, err := target(ctx, admin, username)
	if !ok {
		return err
	}
	// A pointer, so that a body without the flag is refused instead of read as
	// false, which would remove an admin.
	var in struct {
		Admin *bool `json:"admin"`
	}
	if err := ctx.Bind(&in); err != nil || in.Admin == nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	if err := db.SetAccountAdmin(h.DB, name, *in.Admin); err != nil {
		return answerAccountError(ctx, err)
	}
	return ctx.NoContent(http.StatusNoContent)
}
func (h *Handler) CreateAccountPasswordLink(ctx echo.Context, username string) error {
	admin, ok, err := requireAdmin(ctx)
	if !ok {
		return err
	}
	name, ok, err := target(ctx, admin, username)
	if !ok {
		return err
	}
	now := h.now()
	// The same code as `account reset-password`.
	_, token, err := db.ResetPassword(h.DB, name, now)
	if err != nil {
		return answerAccountError(ctx, err)
	}
	return ctx.JSON(http.StatusOK, generated.PasswordLink{Token: token, ExpiresAt: now.UTC().Add(db.PasswordLinkValidity)})
}
func (h *Handler) DeleteAccount(ctx echo.Context, username string) error {
	admin, ok, err := requireAdmin(ctx)
	if !ok {
		return err
	}
	name, ok, err := target(ctx, admin, username)
	if !ok {
		return err
	}
	if err := db.DeleteAccount(h.DB, name); err != nil {
		return answerAccountError(ctx, err)
	}
	return ctx.NoContent(http.StatusNoContent)
}
