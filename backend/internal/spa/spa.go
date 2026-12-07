// Package spa serves the built web UI, a single-page app.
package spa

import (
	"io/fs"
	"mime"
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"
)

func init() { registerFontTypes() }

// registerFontTypes gives .woff2 its content type. Go answers a file's type
// from its own list and the host's mime tables (/etc/mime.types, which a
// minimal container may lack); .js, .css, .json and .svg are in Go's own list,
// .woff2 is not. With X-Content-Type-Options: nosniff (#230) a script or a
// stylesheet under the wrong type is refused, and a font would be sent with a
// guessed one, so the web UI's fonts get font/woff2 whatever the host has.
func registerFontTypes() {
	if err := mime.AddExtensionType(".woff2", "font/woff2"); err != nil {
		panic(err)
	}
}

// Register serves the files of fsys at the root of e. A path that names no
// file gets index.html, so the app's own routes (/equipments, …) load it too.
//
// It answers HEAD as it answers GET, without the body: the icon picker checks
// its emoji data with a HEAD (#189). The API, mounted at apiPrefix (e.g.
// "/api"), answers no HEAD, and Echo would hand a HEAD on an API route to this
// catch-all, so a HEAD on apiPrefix or under it keeps its 405 instead of
// getting index.html's headers.
func Register(e *echo.Echo, fsys fs.FS, apiPrefix string) {
	fileServer := http.FileServer(http.FS(fsys))
	e.Match([]string{http.MethodGet, http.MethodHead}, "/*", func(c echo.Context) error {
		path := c.Request().URL.Path
		if path == apiPrefix || strings.HasPrefix(path, apiPrefix+"/") {
			if c.Request().Method == http.MethodHead {
				return echo.ErrMethodNotAllowed
			}
			// No API route matched: a JSON 404, not the web UI (#206).
			return echo.ErrNotFound
		}
		// Check if the file exists in fsys
		if _, err := fs.Stat(fsys, path[1:]); err != nil {
			// Serve index.html for SPA client-side routing
			c.Request().URL.Path = "/"
		}
		echo.WrapHandler(fileServer)(c)
		return nil
	})
}
