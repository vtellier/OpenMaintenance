package handlers

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/attachments"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

const (
	// maxRequestBody is the largest body of any route but the uploads, in
	// bytes (1 MB, doc/server.md "Request size").
	maxRequestBody = 1 << 20
	// formOverhead is what an upload's body may hold beyond the file: the
	// form's own fields.
	formOverhead = 1 << 20
)

// uploadKinds maps the upload routes to the kind of file they take. Their
// body may be as large as the kind's cap plus formOverhead; the checks of
// package attachments on the file's own size stay.
func uploadKinds(baseURL string) map[string]*attachments.Kind {
	return map[string]*attachments.Kind{
		"POST " + baseURL + "/equipments/:equipment_id/files": attachments.Document,
		"PUT " + baseURL + "/equipments/:id/photo":            attachments.EquipmentPhoto,
		"POST " + baseURL + "/equipments/:id/photos":          attachments.EquipmentPhoto,
		"POST " + baseURL + "/interventions/:id/files":        attachments.Photo,
		"POST " + baseURL + "/tasks/:id/files":                attachments.TaskPhoto,
	}
}

// bodyLimit caps the body of every request while it is read, before any
// handler parses it (#229). A larger body gets 413 and a message that states
// the limit.
//
// A body of the 1 MB routes is read into memory here, so a JSON body over the
// limit is refused whichever handler binds it. An upload's body is streamed:
// it is cut off at the limit, and the handler answers 413 when the cut
// reaches its form parsing (see uploadReadError). No temp file is left: the
// parsing removes what it wrote when it fails.
func bodyLimit(baseURL string) echo.MiddlewareFunc {
	uploads := uploadKinds(baseURL)
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(ctx echo.Context) error {
			req := ctx.Request()
			if kind, ok := uploads[req.Method+" "+ctx.Path()]; ok {
				limit := kind.MaxSize() + formOverhead
				if req.ContentLength > limit {
					return refuse(ctx, http.StatusRequestEntityTooLarge, kind.TooLarge())
				}
				req.Body = http.MaxBytesReader(ctx.Response(), req.Body, limit)
				return next(ctx)
			}

			if req.ContentLength > maxRequestBody {
				return refuseShared(ctx, baseURL, http.StatusRequestEntityTooLarge, errRequestTooLarge)
			}
			if req.Body == nil || req.Body == http.NoBody {
				return next(ctx)
			}
			body, err := io.ReadAll(io.LimitReader(req.Body, maxRequestBody+1))
			if err != nil {
				return ctx.JSON(http.StatusBadRequest, errorBody("could not read the request"))
			}
			if len(body) > maxRequestBody {
				return refuseShared(ctx, baseURL, http.StatusRequestEntityTooLarge, errRequestTooLarge)
			}
			req.Body = io.NopCloser(bytes.NewReader(body))
			return next(ctx)
		}
	}
}

var errRequestTooLarge = apierror.New(generated.ErrorCodeRequestTooLarge,
	fmt.Sprintf("the request is too large: at most %d MB", maxRequestBody>>20), apierror.Params{"max": maxRequestBody >> 20})

func refuseShared(ctx echo.Context, baseURL string, status int, err error) error {
	if !strings.HasPrefix(ctx.Request().URL.Path, baseURL+"/") {
		return ctx.JSON(status, errorBody(err.Error()))
	}
	return refuse(ctx, status, err)
}

// uploadReadError answers an upload whose form could not be read: 413 when
// bodyLimit cut the body off, 400 "missing file" otherwise.
func uploadReadError(ctx echo.Context, kind *attachments.Kind, err error) error {
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		return refuse(ctx, http.StatusRequestEntityTooLarge, kind.TooLarge())
	}
	return ctx.JSON(http.StatusBadRequest, errorBody("missing file"))
}
