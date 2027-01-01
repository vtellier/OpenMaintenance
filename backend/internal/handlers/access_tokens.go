package handlers

import (
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// The access tokens of the signed-in account (doc/mcp.md, "API"). None of
// these routes is declared by a tool: a token never reaches them.

const maxTokenName = 100

var errTokenName = apierror.New(generated.ErrorCodeTokenNameInvalid,
	fmt.Sprintf("The name must be 1 to %d characters, on one line.", maxTokenName), apierror.Params{"min": 1, "max": maxTokenName})

func (h *Handler) accessTokenBody(t db.AccessToken, now time.Time) generated.AccessToken {
	spaces := make([]generated.AccessTokenSpace, 0, len(t.Spaces))
	for _, s := range t.Spaces {
		spaces = append(spaces, generated.AccessTokenSpace{Slug: s.Slug, Name: s.Name})
	}
	return generated.AccessToken{
		Id: t.ID, Name: t.Name, Level: generated.AccessTokenLevel(t.Level), Spaces: spaces,
		CreatedAt: t.CreatedAt, ExpiresAt: t.ExpiresAt, LastUsedOn: t.LastUsedOn,
		Ended: t.ExpiresAt != nil && !t.ExpiresAt.After(now),
	}
}

func (h *Handler) ListAccessTokens(ctx echo.Context) error {
	use, ok, err := requireAccount(ctx)
	if !ok {
		return err
	}
	list, err := db.ListAccessTokens(h.DB, use.Account.ID)
	if err != nil {
		return err
	}
	out := make([]generated.AccessToken, 0, len(list))
	for _, t := range list {
		out = append(out, h.accessTokenBody(t, h.now()))
	}
	return ctx.JSON(http.StatusOK, out)
}

// tokenEnd is when a token of this lifetime, made now, ends: nil for never.
func tokenEnd(lifetime string, now time.Time) (end *time.Time, known bool) {
	now = now.UTC().Truncate(time.Second)
	var t time.Time
	switch lifetime {
	case "30d":
		t = now.AddDate(0, 0, 30)
	case "90d":
		t = now.AddDate(0, 0, 90)
	case "1y":
		t = now.AddDate(1, 0, 0)
	case "none":
		return nil, true
	default:
		return nil, false
	}
	return &t, true
}

func (h *Handler) CreateAccessToken(ctx echo.Context) error {
	if refused, err := h.refusePlainHTTP(ctx); refused {
		return err
	}
	use, ok, err := requireAccount(ctx)
	if !ok {
		return err
	}
	var in generated.CreateAccessTokenRequest
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	invalid := func(msg string) error { return ctx.JSON(http.StatusBadRequest, errorBody(msg)) }
	name := strings.TrimSpace(in.Name)
	if n := utf8.RuneCountInString(name); n < 1 || n > maxTokenName || strings.ContainsFunc(name, unicode.IsControl) {
		return refuse(ctx, http.StatusBadRequest, errTokenName)
	}
	level := generated.Change
	if in.Level != nil {
		level = *in.Level
	}
	if level != generated.Read && level != generated.Change && level != generated.Delete {
		return invalid("The level must be read, change or delete.")
	}
	lifetime := "90d"
	if in.Lifetime != nil {
		lifetime = string(*in.Lifetime)
	}
	now := h.now()
	end, known := tokenEnd(lifetime, now)
	if !known {
		return invalid("The lifetime must be 30d, 90d, 1y or none.")
	}
	if len(in.Spaces) == 0 {
		return invalid("Choose at least one space.")
	}
	// Read before the check: if it changes after, the token is not stored.
	hash, err := db.PasswordHash(h.DB, use.Account.ID)
	if err != nil {
		return err
	}
	if answered, err := h.checkCurrentPassword(ctx, use, in.CurrentPassword); answered {
		return err
	}
	token, made, err := db.CreateAccessToken(h.DB, db.NewAccessToken{
		AccountID: use.Account.ID, PasswordHash: hash, Name: name, Level: string(level),
		Slugs: in.Spaces, ExpiresAt: end,
	}, now)
	switch {
	case errors.Is(err, db.ErrSpaceNotFound):
		return refuse(ctx, http.StatusBadRequest, errSpaceNotFound)
	case errors.Is(err, db.ErrTooManyTokens), errors.Is(err, db.ErrPasswordChanged):
		return refuse(ctx, http.StatusConflict, err)
	case err != nil:
		return err
	}
	b := h.accessTokenBody(made, now)
	ctx.Response().Header().Set(echo.HeaderCacheControl, "no-store")
	return ctx.JSON(http.StatusCreated, generated.CreatedAccessToken{
		Id: b.Id, Name: b.Name, Level: b.Level, Spaces: b.Spaces, CreatedAt: b.CreatedAt,
		ExpiresAt: b.ExpiresAt, LastUsedOn: b.LastUsedOn, Ended: b.Ended, Token: token,
	})
}

func (h *Handler) DeleteAccessToken(ctx echo.Context, id int) error {
	use, ok, err := requireAccount(ctx)
	if !ok {
		return err
	}
	err = db.DeleteAccessToken(h.DB, use.Account.ID, id)
	if errors.Is(err, db.ErrTokenNotFound) {
		return refuse(ctx, http.StatusNotFound, err)
	}
	if err != nil {
		return err
	}
	return ctx.NoContent(http.StatusNoContent)
}
