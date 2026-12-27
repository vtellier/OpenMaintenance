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

const wellKnown = "/.well-known/"

// Register serves the files of fsys at the root of e. A path that names no
// file gets index.html, so the app's own routes (/equipments, …) load it too.
//
// A file under assets/ carries its content in its name, so it answers a
// Cache-Control that lets a client keep it for a year; index.html, which
// names those files, it must revalidate every time, and so must an app
// route, which falls back to it (#211).
//
// It answers HEAD as it answers GET, without the body: the icon picker checks
// its emoji data with a HEAD (#189). The API, mounted at apiPrefix (e.g.
// "/api"), answers no HEAD, and Echo would hand a HEAD on an API route to this
// catch-all, so a HEAD on apiPrefix or under it keeps its 405 instead of
// getting index.html's headers.
func Register(e *echo.Echo, fsys fs.FS, apiPrefix string) {
	fileServer := http.FileServer(http.FS(fsys))
	serve := func(c echo.Context) error {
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
			// A client that probes for OAuth metadata must be told there is
			// none, not be given the web UI (#370).
			if strings.HasPrefix(path, wellKnown) {
				return echo.ErrNotFound
			}
			// Serve index.html for SPA client-side routing
			c.Request().URL.Path = "/"
		}
		// The path now names the file served (the fallback above leaves
		// index.html for an app route), so the cache policy follows it: a
		// year for a hashed asset, a revalidation for index.html (#211).
		if strings.HasPrefix(c.Request().URL.Path, "/assets/") {
			c.Response().Header().Set(echo.HeaderCacheControl, "public, max-age=31536000, immutable")
		} else if c.Request().URL.Path == "/" {
			c.Response().Header().Set(echo.HeaderCacheControl, "no-cache")
		}
		echo.WrapHandler(fileServer)(c)
		return nil
	}
	reads := []string{http.MethodGet, http.MethodHead}
	e.Match(reads, "/*", serve)
	// Under /.well-known/, the other methods answer 404 too, not 405. A route
	// of its own takes its reads with it, so they are named again.
	e.Match(reads, wellKnown+"*", serve)
	e.Match([]string{http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete, http.MethodOptions},
		wellKnown+"*", func(echo.Context) error { return echo.ErrNotFound })
}
