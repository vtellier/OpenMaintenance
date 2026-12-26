package main

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/config"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
	"github.com/vtellier/OpenMaintenance/internal/hostcheck"
	"github.com/vtellier/OpenMaintenance/internal/models"
	"github.com/vtellier/OpenMaintenance/internal/spa"
)

// wantSecurityHeaders is the table of doc/server.md, "Security headers", written
// out literally: the test must disagree with the code if either drifts.
var wantSecurityHeaders = map[string]string{
	"Content-Security-Policy":    "default-src 'self'; style-src-elem 'self' 'sha256-rg2BpwZ4T9EADaas/dlxn0KsISPDXXIabE9pnJ++3UQ='; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
	"X-Content-Type-Options":     "nosniff",
	"X-Frame-Options":            "DENY",
	"Referrer-Policy":            "same-origin",
	"Cross-Origin-Opener-Policy": "same-origin",
}

// newFullServer is the server main builds: the middleware, the API and the
// web UI (a small built frontend), on a new database. checkHost turns the
// host-name check on.
func newFullServer(t *testing.T, checkHost bool) (*echo.Echo, *handlers.Handler) {
	t.Helper()
	return newLoggedServer(t, checkHost, io.Discard)
}

// listedName is the one name in server.hostnames of the test server.
const listedName = "maintenance.example.com"

// newLoggedServer is newFullServer with its request log written to logOut.
func newLoggedServer(t *testing.T, checkHost bool, logOut io.Writer) (*echo.Echo, *handlers.Handler) {
	t.Helper()
	dir := t.TempDir()
	cfg, err := config.LoadFrom(dir)
	if err != nil {
		t.Fatal(err)
	}
	srv := cfg.Server
	srv.CheckHost = checkHost
	if srv.HostChecker, err = hostcheck.New([]string{listedName}); err != nil {
		t.Fatal(err)
	}
	database, err := db.InitDB(filepath.Join(dir, "maintenance.db"), "test", db.BackupConfig{Enabled: false})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { database.Close() })

	e := echo.New()
	useMiddleware(e, srv, logOut)
	spa.Register(e, fstest.MapFS{
		"index.html":             {Data: []byte("<!doctype html><title>OpenMaintenance</title>")},
		"theme.js":               {Data: []byte("document.documentElement.dataset.theme='light'")},
		"assets/inter-abc.woff2": {Data: []byte("wOF2")},
	}, "/api")
	h := &handlers.Handler{DB: database, Version: "test", BaseDir: dir}
	handlers.Register(e, h, "/api")
	return e, h
}

func assertSecurityHeaders(t *testing.T, rec *httptest.ResponseRecorder) {
	t.Helper()
	for name, want := range wantSecurityHeaders {
		if got := rec.Header().Values(name); len(got) != 1 || got[0] != want {
			t.Errorf("%s = %q, want exactly %q (status %d, %s)", name, got, want, rec.Code, rec.Body.String())
		}
	}
}

// Issue #230: every response carries the five security headers: an API
// route, the web UI's files and the error answers.
func TestUseMiddleware_EveryResponseCarriesTheSecurityHeaders(t *testing.T) {
	e, _ := newFullServer(t, true)

	tests := []struct {
		name       string
		method     string
		path       string
		host       string
		wantStatus int
	}{
		{"API route", http.MethodGet, "/api/version", "127.0.0.1:3001", http.StatusOK},
		{"index.html", http.MethodGet, "/", "127.0.0.1:3001", http.StatusOK},
		{"app route falling back to index.html", http.MethodGet, "/equipments", "127.0.0.1:3001", http.StatusOK},
		{"script file", http.MethodGet, "/theme.js", "127.0.0.1:3001", http.StatusOK},
		{"font file", http.MethodGet, "/assets/inter-abc.woff2", "127.0.0.1:3001", http.StatusOK},
		{"404 on an API path", http.MethodGet, "/api/nope", "127.0.0.1:3001", http.StatusNotFound},
		{"405 on an API path", http.MethodPatch, "/api/version", "127.0.0.1:3001", http.StatusMethodNotAllowed},
		{"421 from the host check", http.MethodGet, "/api/version", "evil.example", http.StatusMisdirectedRequest},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(tt.method, tt.path, nil)
			req.Host = tt.host
			rec := httptest.NewRecorder()
			e.ServeHTTP(rec, req)
			if rec.Code != tt.wantStatus {
				t.Fatalf("expected %d, got %d (%s)", tt.wantStatus, rec.Code, rec.Body.String())
			}
			assertSecurityHeaders(t, rec)
		})
	}
}

// Issue #230: the 413 of the body limit, the 401 of the sign-in gate and the
// 500 of a panic carry the headers too.
func TestUseMiddleware_RefusalsAndFailuresCarryTheSecurityHeaders(t *testing.T) {
	t.Run("413 from the body limit", func(t *testing.T) {
		e, _ := newFullServer(t, false)
		req := httptest.NewRequest(http.MethodPost, "/api/spaces/my-space/equipments", strings.NewReader(strings.Repeat("x", 2<<20)))
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		if rec.Code != http.StatusRequestEntityTooLarge {
			t.Fatalf("expected 413, got %d (%s)", rec.Code, rec.Body.String())
		}
		assertSecurityHeaders(t, rec)
	})

	t.Run("401 from the sign-in gate", func(t *testing.T) {
		e, h := newFullServer(t, false)
		if _, _, err := db.AddAccount(h.DB, "owner", true, time.Now()); err != nil {
			t.Fatalf("AddAccount: %v", err)
		}
		req := httptest.NewRequest(http.MethodGet, "/api/spaces/my-space/equipments", nil)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("expected 401, got %d (%s)", rec.Code, rec.Body.String())
		}
		assertSecurityHeaders(t, rec)
	})

	t.Run("500 from a panic", func(t *testing.T) {
		e, _ := newFullServer(t, false)
		e.GET("/boom", func(echo.Context) error { panic("boom") })
		req := httptest.NewRequest(http.MethodGet, "/boom", nil)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		if rec.Code != http.StatusInternalServerError {
			t.Fatalf("expected 500, got %d (%s)", rec.Code, rec.Body.String())
		}
		assertSecurityHeaders(t, rec)
	})
}

// Issue #230: an attachment, served from the files tree, carries the headers
// (and nosniff keeps a hostile upload from being run as a page).
func TestUseMiddleware_AnAttachmentCarriesTheSecurityHeaders(t *testing.T) {
	e, h := newFullServer(t, false)
	eq := &models.Equipment{Name: "Engine"}
	if err := db.CreateEquipment(h.DB, firstSpace(t, h.DB), eq); err != nil {
		t.Fatal(err)
	}

	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	part, err := w.CreateFormFile("file", "notes.txt")
	if err != nil {
		t.Fatal(err)
	}
	part.Write([]byte("<script>alert(1)</script>"))
	w.Close()
	up := httptest.NewRequest(http.MethodPost, "/api/equipments/"+strconv.Itoa(eq.ID)+"/files", &body)
	up.Header.Set(echo.HeaderContentType, w.FormDataContentType())
	upRec := httptest.NewRecorder()
	e.ServeHTTP(upRec, up)
	if upRec.Code != http.StatusCreated {
		t.Fatalf("upload: expected 201, got %d (%s)", upRec.Code, upRec.Body.String())
	}
	var stored struct {
		URL string `json:"url"`
	}
	if err := json.Unmarshal(upRec.Body.Bytes(), &stored); err != nil || stored.URL == "" {
		t.Fatalf("upload: no url in %s (%v)", upRec.Body.String(), err)
	}

	req := httptest.NewRequest(http.MethodGet, stored.URL, nil)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("download: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	assertSecurityHeaders(t, rec)
}

// Issue #317: ?view=1 on a PDF showed a blank viewer in Chrome — the response
// kept the app's Content-Security-Policy, whose object-src 'none' forbids the
// browser's PDF viewer. An inline PDF (view=1 and a sniffed application/pdf)
// carries its own policy instead (doc/server.md, "Security headers");
// downloads, inline images and every other response keep the app's.
func TestUseMiddleware_InlinePDFCarriesItsOwnPolicy(t *testing.T) {
	e, h := newFullServer(t, false)
	eq := &models.Equipment{Name: "Engine"}
	if err := db.CreateEquipment(h.DB, firstSpace(t, h.DB), eq); err != nil {
		t.Fatal(err)
	}

	upload := func(t *testing.T, name string, content []byte) string {
		t.Helper()
		var body bytes.Buffer
		w := multipart.NewWriter(&body)
		part, err := w.CreateFormFile("file", name)
		if err != nil {
			t.Fatal(err)
		}
		part.Write(content)
		w.Close()
		up := httptest.NewRequest(http.MethodPost, "/api/equipments/"+strconv.Itoa(eq.ID)+"/files", &body)
		up.Header.Set(echo.HeaderContentType, w.FormDataContentType())
		upRec := httptest.NewRecorder()
		e.ServeHTTP(upRec, up)
		if upRec.Code != http.StatusCreated {
			t.Fatalf("upload %s: expected 201, got %d (%s)", name, upRec.Code, upRec.Body.String())
		}
		var stored struct {
			URL string `json:"url"`
		}
		if err := json.Unmarshal(upRec.Body.Bytes(), &stored); err != nil || stored.URL == "" {
			t.Fatalf("upload %s: no url in %s (%v)", name, upRec.Body.String(), err)
		}
		return stored.URL
	}
	get := func(t *testing.T, url string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, url, nil)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s: expected 200, got %d (%s)", url, rec.Code, rec.Body.String())
		}
		return rec
	}

	const pdfPolicy = "default-src 'none'; object-src 'self'; frame-ancestors 'none'"

	t.Run("an inline PDF carries its own policy, the other headers kept", func(t *testing.T) {
		url := upload(t, "manual.pdf", []byte("%PDF-1.4 fake manual"))
		rec := get(t, url+"?view=1")
		if cd := rec.Header().Get("Content-Disposition"); cd != "inline" {
			t.Errorf("Content-Disposition = %q, want inline", cd)
		}
		if ct := rec.Header().Get("Content-Type"); ct != "application/pdf" {
			t.Errorf("Content-Type = %q, want application/pdf", ct)
		}
		if got := rec.Header().Get("Content-Security-Policy"); got != pdfPolicy {
			t.Errorf("Content-Security-Policy = %q, want %q", got, pdfPolicy)
		}
		for name, want := range map[string]string{
			"X-Content-Type-Options":     "nosniff",
			"X-Frame-Options":            "DENY",
			"Referrer-Policy":            "same-origin",
			"Cross-Origin-Opener-Policy": "same-origin",
		} {
			if got := rec.Header().Get(name); got != want {
				t.Errorf("%s = %q, want %q", name, got, want)
			}
		}
	})

	t.Run("the same PDF downloaded keeps the app's policy", func(t *testing.T) {
		url := upload(t, "manual.pdf", []byte("%PDF-1.4 fake manual"))
		rec := get(t, url)
		if cd := rec.Header().Get("Content-Disposition"); !strings.HasPrefix(cd, "attachment") {
			t.Errorf("Content-Disposition = %q, want a download", cd)
		}
		assertSecurityHeaders(t, rec)
	})

	t.Run("an inline image keeps the app's policy", func(t *testing.T) {
		url := upload(t, "photo.jpg", []byte("\xFF\xD8\xFF\xE0 rest of jpeg"))
		rec := get(t, url+"?view=1")
		if cd := rec.Header().Get("Content-Disposition"); cd != "inline" {
			t.Errorf("Content-Disposition = %q, want inline", cd)
		}
		if ct := rec.Header().Get("Content-Type"); ct != "image/jpeg" {
			t.Errorf("Content-Type = %q, want image/jpeg", ct)
		}
		assertSecurityHeaders(t, rec)
	})
}

// firstSpace is the one space of a fresh database.
func firstSpace(t *testing.T, conn *sql.DB) db.Space {
	t.Helper()
	s, err := db.OpenInstanceSpace(conn)
	if err != nil {
		t.Fatalf("OpenInstanceSpace: %v", err)
	}
	return s
}
