package tests

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
)

// Issue #229: a 500 answers {"error":"internal error"}, with no SQL, path or
// driver message, and the real error goes to the log with the method and the
// path of the request.
func TestInternalError_AnswersGenericBodyAndLogsTheCause(t *testing.T) {
	tests := []struct {
		name   string
		method string
		path   string
		body   string
	}{
		{"list equipments", http.MethodGet, "/api/spaces/my-space/equipments", ""},
		{"get an equipment", http.MethodGet, "/api/equipments/1", ""},
		{"create an equipment", http.MethodPost, "/api/spaces/my-space/equipments", `{"name":"Engine"}`},
		{"list groups", http.MethodGet, "/api/spaces/my-space/groups", ""},
		{"list tasks", http.MethodGet, "/api/equipments/1/tasks", ""},
		{"list interventions", http.MethodGet, "/api/equipments/1/interventions", ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			e, h, _ := newTestServer(t)
			logged := captureLog(t)
			h.DB.Close()

			req := httptest.NewRequest(tt.method, tt.path, strings.NewReader(tt.body))
			req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
			rec := httptest.NewRecorder()
			e.ServeHTTP(rec, req)

			if rec.Code != http.StatusInternalServerError {
				t.Fatalf("expected 500, got %d (%s)", rec.Code, rec.Body.String())
			}
			if got, want := strings.TrimSpace(rec.Body.String()), `{"error":"internal error"}`; got != want {
				t.Errorf("body = %s, want %s", got, want)
			}
			if !strings.Contains(logged.String(), tt.method+" "+tt.path+": ") ||
				!strings.Contains(logged.String(), "closed") {
				t.Errorf("log does not hold %q and the cause:\n%s", tt.method+" "+tt.path, logged.String())
			}
		})
	}
}

// Issue #229: an error no handler answered, and a panic, reach the client as
// the same generic 500; a 4xx keeps its reason.
func TestInternalError_UnhandledErrorAndPanicAreGeneric(t *testing.T) {
	tests := []struct {
		name      string
		handler   echo.HandlerFunc
		wantCode  int
		wantBody  string
		wantInLog string
	}{
		{"plain error", func(echo.Context) error { return errors.New("SELECT secret FROM /var/lib/x") },
			500, `{"error":"internal error"}`, "SELECT secret FROM /var/lib/x"},
		{"500 with an internal cause", func(echo.Context) error {
			return echo.NewHTTPError(500, "boom").SetInternal(errors.New("disk /var/lib/x"))
		}, 500, `{"error":"internal error"}`, "disk /var/lib/x"},
		{"5xx other than 500 keeps its status", func(echo.Context) error {
			return echo.NewHTTPError(503, "upstream /var/lib/x down")
		}, 503, `{"error":"internal error"}`, "upstream /var/lib/x down"},
		{"panic", func(echo.Context) error { panic("nil map in /srv/app.go") },
			500, `{"error":"internal error"}`, "nil map in /srv/app.go"},
		{"4xx keeps its reason", func(echo.Context) error { return echo.NewHTTPError(400, "bad thing") },
			400, `{"message":"bad thing"}`, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			e, _, _ := newTestServer(t)
			logged := captureLog(t)
			e.GET("/api/boom", tt.handler)

			rec := httptest.NewRecorder()
			e.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/boom", nil))

			if rec.Code != tt.wantCode {
				t.Fatalf("expected %d, got %d (%s)", tt.wantCode, rec.Code, rec.Body.String())
			}
			if got := strings.TrimSpace(rec.Body.String()); got != tt.wantBody {
				t.Errorf("body = %s, want %s", got, tt.wantBody)
			}
			if tt.wantInLog != "" && !strings.Contains(logged.String(), "GET /api/boom: ") {
				t.Errorf("log lacks the request line:\n%s", logged.String())
			}
			if !strings.Contains(logged.String(), tt.wantInLog) {
				t.Errorf("log lacks %q:\n%s", tt.wantInLog, logged.String())
			}
		})
	}
}
