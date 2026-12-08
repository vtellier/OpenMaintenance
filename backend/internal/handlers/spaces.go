package handlers

import (
	"net/http"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/spaces"
)

// requireAccount returns the signed-in account. On an open instance there is
// none: it has answered 401, like Change password (doc/spaces.md, "Open
// instance").
func requireAccount(ctx echo.Context) (db.SessionUse, bool, error) {
	use, signedIn := ctx.Get(signedInKey).(db.SessionUse)
	if !signedIn {
		return db.SessionUse{}, false, ctx.JSON(http.StatusUnauthorized, errorBody("sign in required"))
	}
	return use, true, nil
}

func spaceBody(s db.MemberSpace) generated.Space {
	role := generated.SpaceRole(s.Role)
	return generated.Space{Slug: s.Slug, Name: s.Name, Role: &role}
}

func (h *Handler) ListSpaces(ctx echo.Context) error {
	use, signedIn := ctx.Get(signedInKey).(db.SessionUse)
	if !signedIn {
		// An open instance (the gate answers 401 once an account exists): its
		// one space, with no role.
		s, err := db.OpenInstanceSpace(h.DB)
		if err != nil {
			return err
		}
		return ctx.JSON(http.StatusOK, []generated.Space{{Slug: s.Slug, Name: s.Name}})
	}
	list, err := db.ListSpaces(h.DB, use.Account.ID)
	if err != nil {
		return err
	}
	out := make([]generated.Space, 0, len(list))
	for _, s := range list {
		out = append(out, spaceBody(s))
	}
	return ctx.JSON(http.StatusOK, out)
}

func (h *Handler) CreateSpace(ctx echo.Context) error {
	use, ok, err := requireAccount(ctx)
	if !ok {
		return err
	}
	var in generated.CreateSpaceRequest
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	name, nerr := spaces.ValidateName(in.Name)
	if nerr != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody(nerr.Error()))
	}
	created, err := db.CreateSpace(h.DB, use.Account.ID, name, h.now())
	if err != nil {
		return err
	}
	return ctx.JSON(http.StatusCreated, spaceBody(created))
}

func notYet(ctx echo.Context) error {
	if _, ok, err := requireAccount(ctx); !ok {
		return err
	}
	return ctx.NoContent(http.StatusNotImplemented)
}

func (h *Handler) UpdateSpace(ctx echo.Context, slug string) error      { return notYet(ctx) }
func (h *Handler) DeleteSpace(ctx echo.Context, slug string) error      { return notYet(ctx) }
func (h *Handler) ListSpaceMembers(ctx echo.Context, slug string) error { return notYet(ctx) }
func (h *Handler) SetSpaceMemberRole(ctx echo.Context, slug string, username string) error {
	return notYet(ctx)
}
func (h *Handler) RemoveSpaceMember(ctx echo.Context, slug string, username string) error {
	return notYet(ctx)
}
