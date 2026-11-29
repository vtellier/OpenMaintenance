package tests

import (
	"net/http"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
)

// Issue #206: a GET on an /api path that no API route matches got the web
// UI's index.html with 200. It must get a JSON 404, while the web UI's own
// unknown paths keep falling back to index.html.
func TestSPA_UnknownAPIPathIs404JSON(t *testing.T) {
	e := newSPAServer(t)

	for _, path := range []string{"/api/nope", "/api/equipments/nope/deeper", "/api"} {
		t.Run(path, func(t *testing.T) {
			rec := serve(e, http.MethodGet, path)
			if rec.Code != http.StatusNotFound {
				t.Fatalf("GET %s: expected 404, got %d (%s)", path, rec.Code, rec.Body.String())
			}
			if ct := rec.Header().Get(echo.HeaderContentType); !strings.HasPrefix(ct, echo.MIMEApplicationJSON) {
				t.Errorf("GET %s: Content-Type = %q, want JSON (%s)", path, ct, rec.Body.String())
			}
			if strings.Contains(rec.Body.String(), "<title>") {
				t.Errorf("GET %s: got index.html instead of an API error: %s", path, rec.Body.String())
			}
		})
	}
}

func TestSPA_UnknownWebPathStillGetsIndex(t *testing.T) {
	e := newSPAServer(t)

	// "/apiary" and "/api-docs" look like the /api prefix but are web UI routes.
	for _, path := range []string{"/some/app/route", "/apiary", "/api-docs"} {
		rec := serve(e, http.MethodGet, path)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s: expected 200, got %d", path, rec.Code)
		}
		if !strings.Contains(rec.Body.String(), spaIndex) {
			t.Errorf("GET %s: expected index.html, got %q", path, rec.Body.String())
		}
	}
}
