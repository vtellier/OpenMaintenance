package tests

import (
	"bytes"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
)

// multipartBody is a form with one "file" field of n zero bytes.
func multipartBody(t *testing.T, filename string, n int) (*bytes.Buffer, string) {
	t.Helper()
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	part, err := w.CreateFormFile("file", filename)
	if err != nil {
		t.Fatalf("CreateFormFile: %v", err)
	}
	part.Write(make([]byte, n))
	w.Close()
	return &body, w.FormDataContentType()
}

// emptyTempDir points the temp directory at a new empty one and returns it:
// multipart parsing spills big files there.
func emptyTempDir(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("TMPDIR", dir)
	return dir
}

// Issue #229: a body over the limit of its route is cut off while it is read
// and answered 413, with the limit in the message, whether or not the client
// declared its length.
func TestRequestSize_OverTheLimitGets413(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	invID := seedIntervention(t, h, eqID, seedTask(t, h, eqID))

	jsonBody := `{"name":"` + strings.Repeat("x", 1<<20) + `"}`
	docBody, docType := multipartBody(t, "manual.pdf", 51<<20)
	photoBody, photoType := multipartBody(t, "photo.png", 11<<20)

	tests := []struct {
		name        string
		url         string
		contentType string
		body        []byte
		wantError   string
	}{
		{"JSON body over 1 MB", "/api/equipments", echo.MIMEApplicationJSON,
			[]byte(jsonBody), "the request is too large: at most 1 MB"},
		{"document over 50 MB + 1 MB", "/api/equipments/" + itoa(eqID) + "/files", docType,
			docBody.Bytes(), "the file is too large: at most 50 MB"},
		{"photo over 10 MB + 1 MB", "/api/interventions/" + itoa(invID) + "/files", photoType,
			photoBody.Bytes(), "the file is too large: at most 10 MB"},
	}
	for _, tt := range tests {
		for _, declared := range []bool{true, false} {
			name := tt.name + ", length declared"
			if !declared {
				name = tt.name + ", length not declared"
			}
			t.Run(name, func(t *testing.T) {
				tmp := emptyTempDir(t)
				var body io.Reader = bytes.NewReader(tt.body)
				if !declared {
					// A reader of unknown type: no Content-Length.
					body = io.MultiReader(body)
				}
				req := httptest.NewRequest(http.MethodPost, tt.url, body)
				req.Header.Set(echo.HeaderContentType, tt.contentType)
				if !declared {
					req.ContentLength = -1
				}
				rec := httptest.NewRecorder()
				e.ServeHTTP(rec, req)

				if rec.Code != http.StatusRequestEntityTooLarge {
					t.Fatalf("got %d, want 413 (%.200s)", rec.Code, rec.Body.String())
				}
				want := `{"error":"` + tt.wantError + `"}`
				if got := strings.TrimSpace(rec.Body.String()); got != want {
					t.Errorf("body = %s, want %s", got, want)
				}
				left, err := os.ReadDir(tmp)
				if err != nil {
					t.Fatal(err)
				}
				if len(left) != 0 {
					t.Errorf("temp directory is not empty: %d entries, first %s", len(left), left[0].Name())
				}
			})
		}
	}
}

// Issue #229: a body at the limit still goes through.
func TestRequestSize_AtTheLimitIsAccepted(t *testing.T) {
	e, _, _ := newTestServer(t)

	prefix, suffix := `{"name":"`, `"}`
	body := prefix + strings.Repeat("x", 1<<20-len(prefix)-len(suffix)) + suffix
	req := httptest.NewRequest(http.MethodPost, "/api/equipments", strings.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code == http.StatusRequestEntityTooLarge {
		t.Fatalf("a body of exactly 1 MB got 413 (%s)", rec.Body.String())
	}
}
