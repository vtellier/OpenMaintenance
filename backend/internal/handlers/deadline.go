package handlers

import (
	"net/http"
	"time"

	"github.com/labstack/echo/v4"
)

// FileTransferTimeout is how long an upload may take to arrive, and a file
// download to leave: a 50 MB document over a slow mobile link fits (#229,
// doc/server.md). The server's own timeouts are short.
const FileTransferTimeout = 10 * time.Minute

// extendUploadDeadlines gives the request FileTransferTimeout to arrive and
// the response as long to leave, from now: the server's write deadline runs
// from the headers, so an upload that takes long would otherwise lose its
// response. Call it first thing in an upload handler. Where the writer has no
// deadline to set (a test's recorder), it does nothing.
func extendUploadDeadlines(ctx echo.Context) {
	// Echo's response lets http.ResponseController reach the connection.
	rc := http.NewResponseController(ctx.Response())
	deadline := time.Now().Add(FileTransferTimeout)
	_ = rc.SetReadDeadline(deadline)
	_ = rc.SetWriteDeadline(deadline)
}

// extendWriteDeadline gives the response FileTransferTimeout to leave, from
// now. Call it first thing in a file download handler.
func extendWriteDeadline(ctx echo.Context) {
	_ = http.NewResponseController(ctx.Response()).SetWriteDeadline(time.Now().Add(FileTransferTimeout))
}
