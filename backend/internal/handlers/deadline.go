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

// extendReadDeadline gives the request FileTransferTimeout to arrive, from
// now. Call it first thing in an upload handler. Where the writer has no
// deadline to set (a test's recorder), it does nothing.
func extendReadDeadline(ctx echo.Context) {
	// Echo's response lets http.ResponseController reach the connection.
	_ = http.NewResponseController(ctx.Response()).SetReadDeadline(time.Now().Add(FileTransferTimeout))
}

// extendWriteDeadline gives the response FileTransferTimeout to leave, from
// now. Call it first thing in a file download handler.
func extendWriteDeadline(ctx echo.Context) {
	_ = http.NewResponseController(ctx.Response()).SetWriteDeadline(time.Now().Add(FileTransferTimeout))
}
