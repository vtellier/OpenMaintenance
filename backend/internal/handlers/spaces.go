package handlers

import (
	"errors"
	"net/http"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/accounts"
	"github.com/vtellier/OpenMaintenance/internal/apierror"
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

// spaceBody is a space as the list, create and update answers show it:
// slug, name, drawing, role (doc/spaces.md, the routes table).
func spaceBody(s db.MemberSpace) generated.Space {
	role := generated.SpaceRole(s.Role)
	drawing := generated.SpaceDrawing(s.Drawing)
	return generated.Space{Slug: s.Slug, Name: s.Name, Drawing: &drawing, Role: &role}
}

func (h *Handler) ListSpaces(ctx echo.Context) error {
	use, signedIn := ctx.Get(signedInKey).(db.SessionUse)
	if !signedIn {
		// An open instance (the gate answers 401 once an account exists): its
		// one space, with no role, and always the drawing none, whatever the
		// column holds: its space cannot be edited (doc/spaces.md, "Drawing").
		s, err := db.OpenInstanceSpace(h.DB)
		if err != nil {
			return err
		}
		drawing := generated.SpaceDrawingNone
		return ctx.JSON(http.StatusOK, []generated.Space{{Slug: s.Slug, Name: s.Name, Drawing: &drawing}})
	}
	list, err := db.ListSpaces(h.DB, use.Account.ID)
	if err != nil {
		return err
	}
	out := make([]generated.Space, 0, len(list))
	for _, s := range list {
		if !tokenAllows(ctx, s.ID) {
			continue
		}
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
	drawing := spaces.DrawingNone
	if in.Drawing != nil {
		if derr := spaces.ValidateDrawing(string(*in.Drawing)); derr != nil {
			return ctx.JSON(http.StatusBadRequest, errorBody(derr.Error()))
		}
		drawing = string(*in.Drawing)
	}
	created, err := db.CreateSpace(h.DB, use.Account.ID, name, drawing, h.now())
	if err != nil {
		return err
	}
	return ctx.JSON(http.StatusCreated, spaceBody(created))
}

// ownersOnly is the answer to a member who is not an owner, on a route for
// owners: they already know the space exists.
const ownersOnly = "owners only"

const spaceNotFound = "Space not found"

var errSpaceNotFound = apierror.New(generated.ErrorCodeSpaceNotFound, spaceNotFound, nil)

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
	if err == nil && !tokenAllows(ctx, space.ID) {
		space, err = db.MemberSpace{}, db.ErrSpaceNotFound
	}
	if errors.Is(err, db.ErrSpaceNotFound) {
		return use, space, false, ctx.JSON(http.StatusNotFound, errorBody(spaceNotFound))
	}
	if err != nil {
		return use, space, false, err
	}
	return use, space, true, nil
}

// pathSpace returns the space a list or create route names in its path (doc/
// spaces.md, "Lists and creates name the space"): one of the caller's. On an
// open instance, the one space, if the slug is its. Any other slug has been
// answered 404, whether such a space exists or not.
func (h *Handler) pathSpace(ctx echo.Context, slug string) (db.Space, bool, error) {
	if _, signedIn := ctx.Get(signedInKey).(db.SessionUse); !signedIn {
		space, err := db.OpenInstanceSpace(h.DB)
		if err != nil && !errors.Is(err, db.ErrSpaceNotFound) {
			return space, false, err
		}
		if err != nil || space.Slug != slug {
			return space, false, ctx.JSON(http.StatusNotFound, errorBody(spaceNotFound))
		}
		return space, true, nil
	}
	_, member, ok, err := h.callerSpace(ctx, slug)
	return member.Space, ok, err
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
	// Without a drawing, the space keeps its own.
	drawing := space.Drawing
	if in.Drawing != nil {
		if derr := spaces.ValidateDrawing(string(*in.Drawing)); derr != nil {
			return ctx.JSON(http.StatusBadRequest, errorBody(derr.Error()))
		}
		drawing = string(*in.Drawing)
	}
	if err := db.UpdateSpace(h.DB, space.ID, name, in.Slug, drawing, h.now()); errors.Is(err, db.ErrSlugTaken) {
		return ctx.JSON(http.StatusConflict, errorBody(err.Error()))
	} else if err != nil {
		return err
	}
	space.Name, space.Slug, space.Drawing = name, in.Slug, drawing
	return ctx.JSON(http.StatusOK, spaceBody(space))
}

func (h *Handler) ListSpaceMembers(ctx echo.Context, slug string) error {
	_, space, ok, err := h.callerSpace(ctx, slug)
	if !ok {
		return err
	}
	list, err := db.ListMembers(h.DB, space.ID)
	if err != nil {
		return err
	}
	out := make([]generated.SpaceMember, 0, len(list))
	for _, m := range list {
		out = append(out, generated.SpaceMember{Username: m.Username, Role: generated.SpaceRole(m.Role)})
	}
	return ctx.JSON(http.StatusOK, out)
}

const noSuchMember = "No such member."

// answerMemberError answers the errors of the membership changes that are not
// a 500.
func answerMemberError(ctx echo.Context, err error) error {
	switch {
	case errors.Is(err, db.ErrNotMember):
		return ctx.JSON(http.StatusNotFound, errorBody(noSuchMember))
	case errors.Is(err, db.ErrLastOwner):
		return ctx.JSON(http.StatusConflict, errorBody(err.Error()))
	}
	return err
}

// memberUsername normalizes the username in the path of a members route. A
// username that cannot be one names no member: it has answered 404.
func memberUsername(ctx echo.Context, username string) (string, bool, error) {
	name, err := accounts.NormalizeUsername(username)
	if err != nil {
		return "", false, ctx.JSON(http.StatusNotFound, errorBody(noSuchMember))
	}
	return name, true, nil
}

func (h *Handler) SetSpaceMemberRole(ctx echo.Context, slug string, username string) error {
	_, space, ok, err := h.ownedSpace(ctx, slug)
	if !ok {
		return err
	}
	var in generated.SetSpaceMemberRoleRequest
	if err := ctx.Bind(&in); err != nil || (in.Role != db.RoleOwner && in.Role != db.RoleMember) {
		return ctx.JSON(http.StatusBadRequest, errorBody("role must be owner or member"))
	}
	name, ok, err := memberUsername(ctx, username)
	if !ok {
		return err
	}
	if err := db.SetMemberRole(h.DB, space.ID, name, string(in.Role)); err != nil {
		return answerMemberError(ctx, err)
	}
	return ctx.NoContent(http.StatusNoContent)
}

// RemoveSpaceMember removes a member, or lets one leave: any member can
// remove themselves, only an owner can remove someone else.
func (h *Handler) RemoveSpaceMember(ctx echo.Context, slug string, username string) error {
	use, space, ok, err := h.callerSpace(ctx, slug)
	if !ok {
		return err
	}
	name, ok, err := memberUsername(ctx, username)
	if !ok {
		return err
	}
	if name != use.Account.Username && space.Role != db.RoleOwner {
		return ctx.JSON(http.StatusForbidden, errorBody(ownersOnly))
	}
	if err := db.RemoveMember(h.DB, space.ID, name); err != nil {
		return answerMemberError(ctx, err)
	}
	return ctx.NoContent(http.StatusNoContent)
}

func (h *Handler) DeleteSpace(ctx echo.Context, slug string) error {
	_, space, ok, err := h.ownedSpace(ctx, slug)
	if !ok {
		return err
	}
	if err := db.DeleteSpace(h.DB, h.attachments(), space.ID); err != nil {
		return err
	}
	return ctx.NoContent(http.StatusNoContent)
}
