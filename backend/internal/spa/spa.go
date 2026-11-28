// Package spa serves the built web UI, a single-page app.
package spa

import (
	"io/fs"
	"net/http"

	"github.com/labstack/echo/v4"
)

// Register serves the files of fsys at the root of e. A path that names no
// file gets index.html, so the app's own routes (/equipments, …) load it too.
func Register(e *echo.Echo, fsys fs.FS) {
	fileServer := http.FileServer(http.FS(fsys))
	e.GET("/*", func(c echo.Context) error {
		path := c.Request().URL.Path
		// Check if the file exists in the embedded FS
		if _, err := fs.Stat(fsys, path[1:]); err != nil {
			// Serve index.html for SPA client-side routing
			c.Request().URL.Path = "/"
		}
		echo.WrapHandler(fileServer)(c)
		return nil
	})
}
