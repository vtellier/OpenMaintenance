package handlers

import (
	"net/http"

	"github.com/labstack/echo/v4"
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
func (h *Handler) SetAccountAdmin(ctx echo.Context, username string) error {
	if _, ok, err := requireAdmin(ctx); !ok {
		return err
	}
	return ctx.NoContent(http.StatusNotImplemented)
}
func (h *Handler) CreateAccountPasswordLink(ctx echo.Context, username string) error {
	if _, ok, err := requireAdmin(ctx); !ok {
		return err
	}
	return ctx.NoContent(http.StatusNotImplemented)
}
func (h *Handler) DeleteAccount(ctx echo.Context, username string) error {
	if _, ok, err := requireAdmin(ctx); !ok {
		return err
	}
	return ctx.NoContent(http.StatusNotImplemented)
}
