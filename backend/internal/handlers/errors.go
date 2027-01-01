package handlers

import (
	"errors"
	"log"
	"net/http"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// internalErrorBody is what a 500 answers (doc/server.md, "Errors"): nothing
// of the real error, which can hold SQL, a path or a driver message.
const internalErrorBody = "internal error"

// HTTPErrorHandler is the one place that answers an error a handler returned
// (#229). A 5xx (a 500, unless an HTTPError says another)
// is {"error": "internal error"} and the real error goes to the log, with
// the method and the path of the request. Anything else is Echo's own
// answer: a 4xx keeps its reason.
//
// Install it as Echo's HTTPErrorHandler, with the Recover middleware right
// after the request log, so a panic anywhere answers like any other 500.
//
// A handler fails with a 500 by returning its error; it never writes the
// error into a response. A panic reaches here through the Recover middleware.
func HTTPErrorHandler(err error, ctx echo.Context) {
	if ctx.Response().Committed {
		return
	}
	cause := err
	code := http.StatusInternalServerError
	var he *echo.HTTPError
	if errors.As(err, &he) {
		// Echo answers with the HTTPError an HTTPError wraps, if any.
		if inner, ok := he.Internal.(*echo.HTTPError); ok {
			he = inner
		}
		if he.Code < http.StatusInternalServerError {
			ctx.Echo().DefaultHTTPErrorHandler(he, ctx)
			return
		}
		code = he.Code // a 5xx other than 500 keeps its status, not its message
		if he.Internal != nil {
			cause = he.Internal
		} else {
			cause = he
		}
	}

	req := ctx.Request()
	log.Printf("%s %s: %v", req.Method, req.URL.EscapedPath(), cause)

	var werr error
	if req.Method == http.MethodHead {
		werr = ctx.NoContent(code)
	} else {
		werr = ctx.JSON(code, errorBody(internalErrorBody))
	}
	if werr != nil {
		ctx.Echo().Logger.Error(werr)
	}
}

func refuse(ctx echo.Context, status int, err error) error {
	return ctx.JSON(status, refusalBody(err))
}

// refusalBody is the sentence of a refusal, with its code and its params when
// it has them.
func refusalBody(err error) generated.ErrorResponse {
	var r *apierror.Error
	if !errors.As(err, &r) {
		return errorBody(err.Error())
	}
	body := errorBody(r.Error())
	body.Code = &r.Code
	if len(r.Params) > 0 {
		params := map[string]any(r.Params)
		body.Params = &params
	}
	return body
}
