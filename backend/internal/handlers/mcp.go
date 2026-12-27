package handlers

// The way into the MCP server (doc/mcp.md): the protections of /mcp, the
// access token, and the API as that token's account.

import (
	"bytes"
	"context"
	"log"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/mcpserver"
)

const (
	mcpPath = "/mcp"
	// tokenSpacesKey holds, on a request made for an access token, the ids of
	// the spaces the token reaches.
	tokenSpacesKey = "token-spaces"
)

// tokenAllows is the one check of a token's spaces: every lookup of a space
// of the caller goes through it. A request that is not a token's (a session,
// an open instance) is not limited.
func tokenAllows(ctx echo.Context, spaceID int64) bool {
	ids, limited := ctx.Get(tokenSpacesKey).([]int64)
	return !limited || slices.Contains(ids, spaceID)
}

// tokenCall is who a request of the in-process API is for, and the tool that
// makes it.
type tokenCall struct {
	use  db.TokenUse
	from mcpserver.From
}

type tokenCallKey struct{}

// registerMCP mounts /mcp on e. Its tools call a second router holding the
// API's handlers, reachable only from here.
func registerMCP(e *echo.Echo, h *Handler, baseURL string) {
	serve := h.serveMCP(h.NewTokenAPI(baseURL), mcpserver.Handler(h.Version))
	e.Any(mcpPath, serve)
	// Nothing lives under it, and it must not fall back to the web UI.
	e.Any(mcpPath+"/*", func(echo.Context) error { return echo.ErrNotFound })
}

// NewTokenAPI builds that second router and returns the API as the account of
// an access token. It is exported for the tests of what the tools rely on.
func (h *Handler) NewTokenAPI(baseURL string) func(db.TokenUse) mcpserver.API {
	api := echo.New()
	api.HTTPErrorHandler = HTTPErrorHandler
	api.Use(middleware.Recover())
	api.Use(asToken(baseURL))
	generated.RegisterHandlersWithBaseURL(api, h, baseURL)
	return func(use db.TokenUse) mcpserver.API {
		return func(c context.Context, from mcpserver.From, method, path string, body []byte) (int, []byte) {
			req, err := http.NewRequestWithContext(context.WithValue(c, tokenCallKey{}, tokenCall{use, from}),
				method, baseURL+path, bytes.NewReader(body))
			if err != nil {
				log.Printf("mcp: %s %q: %v", method, path, err)
				return http.StatusInternalServerError, nil
			}
			if body != nil {
				req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
			}
			rec := httptest.NewRecorder()
			api.ServeHTTP(rec, req)
			// Every write of every tool goes through here, so none can be
			// left out of the log.
			if method != http.MethodGet && rec.Code < http.StatusMultipleChoices {
				logChange(use, from.Tool, path, rec.Body.Bytes())
			}
			return rec.Code, rec.Body.Bytes()
		}
	}
}

// asToken signs a request of the in-process API in as the token's account,
// limited to the token's spaces and to the tool's routes.
func asToken(baseURL string) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(ctx echo.Context) error {
			call, ok := ctx.Request().Context().Value(tokenCallKey{}).(tokenCall)
			route := ctx.Request().Method + " " + strings.TrimPrefix(ctx.Path(), baseURL)
			if !ok || !slices.Contains(call.from.Routes, route) {
				return ctx.JSON(http.StatusForbidden, errorBody("Not available to an access token."))
			}
			ctx.Set(signedInKey, db.SessionUse{Account: call.use.Account})
			ctx.Set(tokenSpacesKey, call.use.SpaceIDs)
			return next(ctx)
		}
	}
}

const tokenPlainHTTPRefused = "Use HTTPS: the access token would cross the network unencrypted."

// serveMCP applies the rules of doc/mcp.md, "The endpoint", in their order,
// then hands the request to the protocol.
func (h *Handler) serveMCP(api func(db.TokenUse) mcpserver.API, protocol http.Handler) echo.HandlerFunc {
	return func(ctx echo.Context) error {
		if h.MCPDisabled {
			return echo.ErrNotFound
		}
		exists, err := db.AccountsExist(h.DB)
		if err != nil {
			return err
		}
		if !exists {
			return ctx.JSON(http.StatusForbidden, errorBody("This OpenMaintenance has no account: create one to connect an agent."))
		}
		r := ctx.Request()
		if h.crossesInClear(r) {
			return ctx.JSON(http.StatusForbidden, errorBody(tokenPlainHTTPRefused))
		}
		now := h.now()
		scheme, token, _ := strings.Cut(r.Header.Get("Authorization"), " ")
		var use db.TokenUse
		ok := false
		if strings.EqualFold(scheme, "Bearer") {
			if use, ok, err = db.FindAccessToken(h.DB, strings.TrimSpace(token), now); err != nil {
				return err
			}
		}
		if !ok {
			// No pointer to OAuth metadata: there is none. No wait either: the
			// agents of many people share an address.
			log.Printf("mcp: token refused: ip=%s", h.clientIP(r))
			ctx.Response().Header().Set(echo.HeaderWWWAuthenticate, "Bearer")
			return ctx.JSON(http.StatusUnauthorized, errorBody("a valid access token is required"))
		}
		if wait := h.tokenRate.take(use.ID, now); wait > 0 {
			ctx.Response().Header().Set("Retry-After", strconv.Itoa(int((wait+time.Second-1)/time.Second)))
			return ctx.JSON(http.StatusTooManyRequests, errorBody("Too many requests with this access token. Try again later."))
		}
		if err := db.RecordTokenUse(h.DB, use, now); err != nil {
			return err
		}
		caller := mcpserver.Caller{Level: mcpserver.ParseLevel(use.Level), API: api(use)}
		protocol.ServeHTTP(ctx.Response(), r.WithContext(mcpserver.WithCaller(r.Context(), caller)))
		return nil
	}
}
