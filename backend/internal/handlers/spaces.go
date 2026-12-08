package handlers

import (
	"errors"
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

// ownersOnly is the answer to a member who is not an owner, on a route for
// owners: they already know the space exists.
const ownersOnly = "owners only"

const spaceNotFound = "Space not found"

// callerSpace returns the signed-in account and the space with this slug if
// the account is a member of it. Otherwise it has answered: 401 on an open
// instance, 404 for a space that is not one of the caller's, whether it exists
// or not.
func (h *Handler) callerSpace(ctx echo.Context, slug string) (db.SessionUse, db.MemberSpace, bool, error) {
	use, ok, err := requireAccount(ctx)
	if !ok {
		return use, db.MemberSpace{}, false, err
	}
	space, err := db.FindMemberSpace(h.DB, use.Account.ID, slug)
	if errors.Is(err, db.ErrSpaceNotFound) {
		return use, space, false, ctx.JSON(http.StatusNotFound, errorBody(spaceNotFound))
	}
	if err != nil {
		return use, space, false, err
	}
	return use, space, true, nil
}

// ownedSpace is callerSpace for the routes of owners: a member who is not one
// gets 403.
func (h *Handler) ownedSpace(ctx echo.Context, slug string) (db.SessionUse, db.MemberSpace, bool, error) {
	use, space, ok, err := h.callerSpace(ctx, slug)
	if !ok {
		return use, space, false, err
	}
	if space.Role != db.RoleOwner {
		return use, space, false, ctx.JSON(http.StatusForbidden, errorBody(ownersOnly))
	}
	return use, space, true, nil
}

func (h *Handler) UpdateSpace(ctx echo.Context, slug string) error {
	_, space, ok, err := h.ownedSpace(ctx, slug)
	if !ok {
		return err
	}
	var in generated.UpdateSpaceRequest
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	name, nerr := spaces.ValidateName(in.Name)
	if nerr != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody(nerr.Error()))
	}
	if serr := spaces.ValidateSlug(in.Slug); serr != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody(serr.Error()))
	}
	if err := db.UpdateSpace(h.DB, space.ID, name, in.Slug, h.now()); errors.Is(err, db.ErrSlugTaken) {
		return ctx.JSON(http.StatusConflict, errorBody(err.Error()))
	} else if err != nil {
		return err
	}
	space.Name, space.Slug = name, in.Slug
	return ctx.JSON(http.StatusOK, spaceBody(space))
}

func notYet(ctx echo.Context) error {
	if _, ok, err := requireAccount(ctx); !ok {
		return err
	}
	return ctx.NoContent(http.StatusNotImplemented)
}

func (h *Handler) DeleteSpace(ctx echo.Context, slug string) error      { return notYet(ctx) }
func (h *Handler) ListSpaceMembers(ctx echo.Context, slug string) error { return notYet(ctx) }
func (h *Handler) SetSpaceMemberRole(ctx echo.Context, slug string, username string) error {
	return notYet(ctx)
}
func (h *Handler) RemoveSpaceMember(ctx echo.Context, slug string, username string) error {
	return notYet(ctx)
}
