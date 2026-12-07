// Package spa serves the built web UI, a single-page app.
package spa

import (
	"io/fs"
	"mime"
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"
)

// Go builds its content types from tables the machine may lack (a minimal
// container has no /etc/mime.types), and its own list has no woff2. With
// X-Content-Type-Options: nosniff (#230) a font served under the wrong type is
// refused, so the types the web UI needs are set here, not left to the host.
func init() {
	for ext, typ := range map[string]string{
		".woff2": "font/woff2",
		".js":    "text/javascript; charset=utf-8",
		".css":   "text/css; charset=utf-8",
		".json":  "application/json",
		".svg":   "image/svg+xml",
	} {
		if err := mime.AddExtensionType(ext, typ); err != nil {
			panic(err)
		}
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
