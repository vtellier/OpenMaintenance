package handlers

import (
	"database/sql"
	"errors"
	"strings"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/apierror"
	dbpackage "github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

var (
	errGroupNameTaken = apierror.New(generated.ErrorCodeGroupNameTaken, "A group with this name already exists", nil)
	errGroupNotFound  = apierror.New(generated.ErrorCodeGroupNotFound, "Group not found", nil)
)

func (h *Handler) ListGroups(ctx echo.Context, slug string) error {
	space, ok, err := h.pathSpace(ctx, slug)
	if !ok {
		return err
	}
	groups, err := dbpackage.ListGroups(h.DB, space.ID)
	if err != nil {
		return err
	}
	return ctx.JSON(200, groups)
}

func (h *Handler) CreateGroup(ctx echo.Context, slug string) error {
	space, ok, err := h.pathSpace(ctx, slug)
	if !ok {
		return err
	}
	input := new(models.Group)
	if err := ctx.Bind(input); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}
	group := &models.Group{Name: strings.TrimSpace(input.Name), Icon: input.Icon}
	if refused, err := h.checkGroupName(ctx, space.ID, group.Name, 0); refused {
		return err
	}
	if err := dbpackage.CreateGroup(h.DB, space, group); err != nil {
		return answerStaleReference(ctx, err)
	}
	return ctx.JSON(201, group)
}

func (h *Handler) UpdateGroup(ctx echo.Context, id int) error {
	input := new(models.Group)
	if err := ctx.Bind(input); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}
	h.rowEdits.Lock()
	defer h.rowEdits.Unlock()
	group, ok, err := h.loadGroup(ctx, id)
	if !ok {
		return err
	}
	return h.editGroup(ctx, group, input)
}

// PatchGroup changes the fields the request sends and keeps the others, by the
// rules of UpdateGroup.
func (h *Handler) PatchGroup(ctx echo.Context, id int) error {
	changes, ok, err := readChanges(ctx)
	if !ok {
		return err
	}

	h.rowEdits.Lock()
	defer h.rowEdits.Unlock()
	group, ok, err := h.loadGroup(ctx, id)
	if !ok {
		return err
	}
	input := new(models.Group)
	if err := overlay(group, changes, input); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}
	return h.editGroup(ctx, group, input)
}

// editGroup gives the group the name and the icon of input, checks and stores
// it, and answers it. The caller holds h.rowEdits.
func (h *Handler) editGroup(ctx echo.Context, group, input *models.Group) error {
	group.Name = strings.TrimSpace(input.Name)
	group.Icon = input.Icon
	if refused, err := h.checkGroupName(ctx, group.SpaceID, group.Name, group.ID); refused {
		return err
	}
	if err := dbpackage.UpdateGroup(h.DB, group); err != nil {
		return err
	}
	return ctx.JSON(200, group)
}

// DeleteGroup deletes a group and ungroups its equipments; it never deletes
// an equipment.
func (h *Handler) DeleteGroup(ctx echo.Context, id int) error {
	if _, ok, err := h.loadGroup(ctx, id); !ok {
		return err
	}
	if err := dbpackage.DeleteGroup(h.DB, id); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return refuse(ctx, 404, errGroupNotFound)
		}
		return err
	}
	return ctx.NoContent(204)
}

// checkGroupName enforces the group name rules (doc/data-model.md, "Group"):
// not empty, and unique ignoring case among the groups of the space other than exceptID.
// A refusal is answered here: the handler returns the error with it when
// refused is true (nil once the answer is written, or the failure that is no
// refusal, a 500).
func (h *Handler) checkGroupName(ctx echo.Context, spaceID int64, name string, exceptID int) (refused bool, err error) {
	if name == "" {
		return true, refuse(ctx, 400, errNameRequired)
	}
	groups, err := dbpackage.ListGroups(h.DB, spaceID)
	if err != nil {
		return true, err
	}
	for _, g := range groups {
		if g.ID != exceptID && strings.EqualFold(g.Name, name) {
			return true, refuse(ctx, 409, errGroupNameTaken)
		}
	}
	return false, nil
}
