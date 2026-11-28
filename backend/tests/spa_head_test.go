package tests

import (
	"net/http"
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
		"assets/data-abc123.json": {Data: []byte(`{"emoji":[]}`)},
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

	for _, path := range []string{"/api", "/api/version", "/api/equipments", "/api/nope"} {
		rec := serve(e, http.MethodHead, path)
		if rec.Code != http.StatusMethodNotAllowed {
			t.Errorf("HEAD %s: expected 405, got %d (Content-Type %q)", path, rec.Code, rec.Header().Get(echo.HeaderContentType))
		}
	}
}
