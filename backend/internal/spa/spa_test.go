package spa

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"

	"github.com/labstack/echo/v4"
)

// Issue #211: the web UI's files were served with no Cache-Control, so the
// icon picker downloaded its emoji data again on every opening. Vite names
// the files under assets/ from their content, so a client may keep those for
// a year; index.html, which names them, it must revalidate every time — and
// an app route, which falls back to index.html, with it. HEAD answers what
// GET answers (#189), so it carries the same policy.
func TestRegister_CacheControl(t *testing.T) {
	fsys := fstest.MapFS{
		"index.html":           {Data: []byte("<!doctype html><title>OpenMaintenance</title>")},
		"assets/app-abc123.js": {Data: []byte("export {}")},
	}
	e := echo.New()
	Register(e, fsys, "/api")

	const immutable = "public, max-age=31536000, immutable"
	tests := []struct {
		name   string
		method string
		path   string
		want   string
	}{
		{"hashed asset on GET", http.MethodGet, "/assets/app-abc123.js", immutable},
		{"hashed asset on HEAD", http.MethodHead, "/assets/app-abc123.js", immutable},
		{"index.html on GET", http.MethodGet, "/", "no-cache"},
		{"index.html on HEAD", http.MethodHead, "/", "no-cache"},
		{"app route on GET falls back to index.html", http.MethodGet, "/equipments", "no-cache"},
		{"app route on HEAD falls back to index.html", http.MethodHead, "/equipments", "no-cache"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			e.ServeHTTP(rec, httptest.NewRequest(tt.method, tt.path, nil))
			if rec.Code != http.StatusOK {
				t.Fatalf("%s %s: expected 200, got %d (%s)", tt.method, tt.path, rec.Code, rec.Body.String())
			}
			if got := rec.Header().Get(echo.HeaderCacheControl); got != tt.want {
				t.Errorf("%s %s: Cache-Control = %q, want %q", tt.method, tt.path, got, tt.want)
			}
		})
	}
}
