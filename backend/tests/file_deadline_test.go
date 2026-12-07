package tests

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// deadlineRecorder is a ResponseRecorder that, like the connection of a real
// server, accepts the deadlines a handler sets with http.ResponseController,
// and remembers them.
type deadlineRecorder struct {
	*httptest.ResponseRecorder
	read, write time.Time
}

func (d *deadlineRecorder) SetReadDeadline(t time.Time) error  { d.read = t; return nil }
func (d *deadlineRecorder) SetWriteDeadline(t time.Time) error { d.write = t; return nil }

// serveWithDeadlines serves req and returns the deadlines the handler set.
func serveWithDeadlines(e *echo.Echo, req *http.Request) *deadlineRecorder {
	rec := &deadlineRecorder{ResponseRecorder: httptest.NewRecorder()}
	e.ServeHTTP(rec, req)
	return rec
}

// wantAbout10Min fails unless d is a deadline about 10 minutes from now (a
// minute of slack for a slow machine; the default values are all shorter).
func wantAbout10Min(t *testing.T, what string, d time.Time) {
	t.Helper()
	if d.IsZero() {
		t.Fatalf("%s: the handler did not set a deadline", what)
	}
	if left := time.Until(d); left < 9*time.Minute || left > 10*time.Minute {
		t.Errorf("%s: deadline in %v, want about 10 minutes", what, left)
	}
}

func multipartPost(t *testing.T, url, filename string, content []byte) *http.Request {
	t.Helper()
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	part, err := w.CreateFormFile("file", filename)
	if err != nil {
		t.Fatalf("CreateFormFile: %v", err)
	}
	part.Write(content)
	w.Close()
	req := httptest.NewRequest(http.MethodPost, url, &body)
	req.Header.Set(echo.HeaderContentType, w.FormDataContentType())
	return req
}

// Issue #229: the server's read deadline is short (1 min); the two upload
// handlers extend it to 10 minutes, first thing, so a 50 MB document over a
// slow link fits. The write deadline too (2 min): an upload that takes longer
// must still be able to write its response.
func TestUploadFile_ExtendsTheReadAndWriteDeadlines(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	invID := seedIntervention(t, h, eqID, seedTask(t, h, eqID))

	tests := []struct {
		name string
		req  func() *http.Request
	}{
		{"document upload", func() *http.Request {
			return multipartPost(t, "/api/equipments/"+itoa(eqID)+"/files", "manual.pdf", []byte("%PDF-1.4"))
		}},
		{"photo upload", func() *http.Request {
			return multipartPost(t, "/api/interventions/"+itoa(invID)+"/files", "before.png", pngBytes)
		}},
		{"document upload to an unknown equipment (before anything else)", func() *http.Request {
			return multipartPost(t, "/api/equipments/9999/files", "manual.pdf", []byte("%PDF-1.4"))
		}},
		{"photo upload to an unknown intervention (before anything else)", func() *http.Request {
			return multipartPost(t, "/api/interventions/9999/files", "before.png", pngBytes)
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rec := serveWithDeadlines(e, tt.req())
			wantAbout10Min(t, "read deadline", rec.read)
			wantAbout10Min(t, "write deadline", rec.write)
		})
	}
}

// Issue #229: the two file download handlers extend the write deadline to 10
// minutes, first thing. The read deadline is left alone.
func TestDownloadFile_ExtendsTheWriteDeadline(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	invID := seedIntervention(t, h, eqID, seedTask(t, h, eqID))

	var doc, photo generated.FileInfo
	if rec := uploadDoc(t, e, eqID, "manual.pdf", []byte("%PDF-1.4")); rec.Code != http.StatusCreated {
		t.Fatalf("upload: %d (%s)", rec.Code, rec.Body.String())
	} else if err := json.Unmarshal(rec.Body.Bytes(), &doc); err != nil {
		t.Fatal(err)
	}
	if rec := uploadPhoto(t, e, invID, "before.png", pngBytes); rec.Code != http.StatusCreated {
		t.Fatalf("upload: %d (%s)", rec.Code, rec.Body.String())
	} else if err := json.Unmarshal(rec.Body.Bytes(), &photo); err != nil {
		t.Fatal(err)
	}

	tests := []struct {
		name     string
		url      string
		wantCode int
	}{
		{"document download", doc.Url, http.StatusOK},
		{"photo download", photo.Url, http.StatusOK},
		{"document download, unknown file (before anything else)", "/api/equipments/" + itoa(eqID) + "/files/nope.pdf", http.StatusNotFound},
		{"photo download, unknown intervention (before anything else)", "/api/interventions/9999/files/nope.png", http.StatusNotFound},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rec := serveWithDeadlines(e, httptest.NewRequest(http.MethodGet, tt.url, nil))
			if rec.Code != tt.wantCode {
				t.Fatalf("status = %d, want %d (%s)", rec.Code, tt.wantCode, rec.Body.String())
			}
			wantAbout10Min(t, "write deadline", rec.write)
			if !rec.read.IsZero() {
				t.Errorf("read deadline set to %v, want it left to the server", rec.read)
			}
		})
	}
}
