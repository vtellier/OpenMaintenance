package main

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/config"
)

// requestLog serves one GET through the server's middleware, with a new
// config.yaml (loopback is the trusted proxy), and returns the request log.
func requestLog(t *testing.T, remote, forwardedFor string) string {
	t.Helper()
	cfg, err := config.LoadFrom(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	var log bytes.Buffer
	e := echo.New()
	useMiddleware(e, cfg.Server, &log)
	e.GET("/", func(c echo.Context) error { return c.String(http.StatusOK, "ok") })

	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.Host = "127.0.0.1:3001"
	req.RemoteAddr = remote
	if forwardedFor != "" {
		req.Header.Set("X-Forwarded-For", forwardedFor)
	}
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("got %d, want 200", rec.Code)
	}
	return log.String()
}

// Issue #227: behind a trusted proxy, the request log shows the real client;
// an X-Forwarded-For from anyone else is ignored.
func TestUseMiddleware_RequestLogShowsTheClientBehindATrustedProxy(t *testing.T) {
	tests := []struct {
		name         string
		remote       string
		forwardedFor string
		wantIP       string
	}{
		{"trusted proxy reports the client", "127.0.0.1:5000", "203.0.113.7", "203.0.113.7"},
		{"forged header from an untrusted client", "198.51.100.9:5000", "203.0.113.7", "198.51.100.9"},
		{"no header from the proxy", "127.0.0.1:5000", "", "127.0.0.1"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			log := requestLog(t, tt.remote, tt.forwardedFor)
			if !strings.Contains(log, `"remote_ip":"`+tt.wantIP+`"`) {
				t.Errorf("request log does not show remote_ip %s:\n%s", tt.wantIP, log)
			}
		})
	}
}

// Issue #229: the server-wide pieces (the error handler and Recover, right
// after the request log) are in useMiddleware, so a panic in anything that
// runs before the API (the host check, CORS, a middleware) gets the generic
// 500 and is logged as one.
func TestUseMiddleware_APanicBeforeTheAPIGetsTheGenericBody(t *testing.T) {
	cfg, err := config.LoadFrom(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	var reqLog bytes.Buffer
	e := echo.New()
	useMiddleware(e, cfg.Server, &reqLog)
	e.Use(func(echo.HandlerFunc) echo.HandlerFunc {
		return func(echo.Context) error { panic("nil map in /srv/app.go") }
	})
	e.GET("/api/x", func(c echo.Context) error { return c.String(http.StatusOK, "ok") })

	req := httptest.NewRequest(http.MethodGet, "/api/x", nil)
	req.Host = "127.0.0.1:3001"
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500, got %d (%s)", rec.Code, rec.Body.String())
	}
	if got, want := strings.TrimSpace(rec.Body.String()), `{"error":"internal error"}`; got != want {
		t.Errorf("body = %s, want %s", got, want)
	}
	if !strings.Contains(reqLog.String(), `"status":500`) {
		t.Errorf("the request log does not show the 500:\n%s", reqLog.String())
	}
}
