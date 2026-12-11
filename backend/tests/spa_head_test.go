package tests

import (
	"net/http"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/spa"
)

const spaIndex = "<!doctype html><title>OpenMaintenance</title>"

// newSPAServer is newTestServer with the web UI served from a small built
// frontend, the way main.go serves the embedded one.
func newSPAServer(t *testing.T) *echo.Echo {
	t.Helper()
	e, _, _ := newTestServer(t)
	spa.Register(e, fstest.MapFS{
		"index.html":              {Data: []byte(spaIndex)},
		"theme.js":                {Data: []byte("document.documentElement.dataset.theme='light'")},
		"assets/data-abc123.json": {Data: []byte(`{"emoji":[]}`)},
		"assets/index-abc.js":     {Data: []byte("export {}")},
		"assets/index-abc.css":    {Data: []byte("body{}")},
		"assets/inter-abc.woff2":  {Data: []byte("wOF2")},
		"icon.svg":                {Data: []byte("<svg xmlns=\"http://www.w3.org/2000/svg\"/>")},
	}, "/api")
	return e
}

// Issue #189: the binary answered 405 to HEAD on the web UI's files, so the
// icon picker, which checks its emoji data with a HEAD, logged a page error
// the second time it opened. HEAD must answer what GET answers, without the
// body: for a file, and for an app route that falls back to index.html.
func TestSPA_HeadAnswersLikeGet(t *testing.T) {
	e := newSPAServer(t)

	for _, path := range []string{"/assets/data-abc123.json", "/equipments", "/"} {
		t.Run(path, func(t *testing.T) {
			get := serve(e, http.MethodGet, path)
			if get.Code != http.StatusOK {
				t.Fatalf("GET %s: expected 200, got %d (%s)", path, get.Code, get.Body.String())
			}

			head := serve(e, http.MethodHead, path)
			if head.Code != get.Code {
				t.Fatalf("HEAD %s: expected %d as GET gives, got %d (Allow: %q, %s)",
					path, get.Code, head.Code, head.Header().Get("Allow"), head.Body.String())
			}
			for _, h := range []string{echo.HeaderContentType, echo.HeaderContentLength} {
				if got, want := head.Header().Get(h), get.Header().Get(h); got != want {
					t.Errorf("HEAD %s: %s = %q, want %q as GET gives", path, h, got, want)
				}
			}
			if head.Body.Len() != 0 {
				t.Errorf("HEAD %s: expected no body, got %q", path, head.Body.String())
			}
		})
	}
}

// The web UI's routes must leave the API alone. An API route still answers
// GET with its JSON, and HEAD on /api or under it still gets 405, as before #189: the
// API answers no HEAD, and must not get index.html's headers instead.
func TestSPA_APIRoutesStillAnswer(t *testing.T) {
	e := newSPAServer(t)

	rec := serve(e, http.MethodGet, "/api/version")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/version: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get(echo.HeaderContentType); ct != echo.MIMEApplicationJSON {
		t.Errorf("GET /api/version: Content-Type = %q, want %q (%s)", ct, echo.MIMEApplicationJSON, rec.Body.String())
	}

	for _, path := range []string{"/api", "/api/version", "/api/spaces/my-space/equipments", "/api/nope"} {
		rec := serve(e, http.MethodHead, path)
		if rec.Code != http.StatusMethodNotAllowed {
			t.Errorf("HEAD %s: expected 405, got %d (Content-Type %q)", path, rec.Code, rec.Header().Get(echo.HeaderContentType))
		}
	}
}

// Issue #230: with X-Content-Type-Options: nosniff a script or stylesheet
// served under the wrong type is refused, and a font under none is a poor
// answer: the web UI's files answer their own type, on any machine (Go reads
// the system's mime tables, which a minimal container may lack, and its own
// list has no woff2).
func TestSPA_WebUIFilesAnswerTheirContentType(t *testing.T) {
	e := newSPAServer(t)
	tests := []struct {
		path     string
		wantType string
	}{
		{"/theme.js", "text/javascript"},
		{"/assets/index-abc.js", "text/javascript"},
		{"/assets/index-abc.css", "text/css"},
		{"/assets/inter-abc.woff2", "font/woff2"},
		{"/assets/data-abc123.json", "application/json"},
		{"/icon.svg", "image/svg+xml"},
		{"/", "text/html"},
	}
	for _, tt := range tests {
		t.Run(tt.path, func(t *testing.T) {
			rec := serve(e, http.MethodGet, tt.path)
			if rec.Code != http.StatusOK {
				t.Fatalf("expected 200, got %d", rec.Code)
			}
			if got := rec.Header().Get(echo.HeaderContentType); !strings.HasPrefix(got, tt.wantType) {
				t.Errorf("Content-Type = %q, want %q", got, tt.wantType)
			}
		})
	}
}

// Issue #211: the web UI's files were served with no Cache-Control, so the
// icon picker downloaded its emoji data again on every opening. Vite names
// the files under assets/ from their content, so a client may keep those for
// a year; index.html, which names them, it must revalidate every time — and
// an app route, which falls back to index.html, with it. A missing asset
// falls back to index.html too, so it answers no-cache, never immutable —
// a client must not keep the fallback for a year. HEAD answers what GET
// answers (#189), so it carries the same policy.
func TestSPA_CacheControl(t *testing.T) {
	e := newSPAServer(t)

	const immutable = "public, max-age=31536000, immutable"
	tests := []struct {
		name   string
		method string
		path   string
		want   string
	}{
		{"hashed asset on GET", http.MethodGet, "/assets/index-abc.js", immutable},
		{"hashed asset on HEAD", http.MethodHead, "/assets/index-abc.js", immutable},
		{"index.html on GET", http.MethodGet, "/", "no-cache"},
		{"index.html on HEAD", http.MethodHead, "/", "no-cache"},
		{"app route on GET falls back to index.html", http.MethodGet, "/equipments", "no-cache"},
		{"app route on HEAD falls back to index.html", http.MethodHead, "/equipments", "no-cache"},
		{"missing asset on GET falls back to index.html", http.MethodGet, "/assets/gone-123.js", "no-cache"},
		{"missing asset on HEAD falls back to index.html", http.MethodHead, "/assets/gone-123.js", "no-cache"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rec := serve(e, tt.method, tt.path)
			if rec.Code != http.StatusOK {
				t.Fatalf("%s %s: expected 200, got %d (%s)", tt.method, tt.path, rec.Code, rec.Body.String())
			}
			if got := rec.Header().Get(echo.HeaderCacheControl); got != tt.want {
				t.Errorf("%s %s: Cache-Control = %q, want %q", tt.method, tt.path, got, tt.want)
			}
		})
	}
}
