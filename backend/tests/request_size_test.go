package tests

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
)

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
	docReq := multipartPost(t, "/", "manual.pdf", make([]byte, 51<<20))
	docBody, _ := io.ReadAll(docReq.Body)
	photoReq := multipartPost(t, "/", "photo.png", make([]byte, 11<<20))
	photoBody, _ := io.ReadAll(photoReq.Body)
	docType, photoType := docReq.Header.Get(echo.HeaderContentType), photoReq.Header.Get(echo.HeaderContentType)

	tests := []struct {
		name        string
		url         string
		contentType string
		body        []byte
		wantBody    string
	}{
		{"JSON body over 1 MB", "/api/spaces/my-space/equipments", echo.MIMEApplicationJSON,
			[]byte(jsonBody), `{"code":"request_too_large","error":"the request is too large: at most 1 MB","params":{"max":1}}`},
		{"document over 50 MB + 1 MB", "/api/equipments/" + itoa(eqID) + "/files", docType,
			docBody, `{"code":"file_too_large","error":"file exceeds the 50 MB limit","params":{"max":50}}`},
		{"photo over 10 MB + 1 MB", "/api/interventions/" + itoa(invID) + "/files", photoType,
			photoBody, `{"code":"file_too_large","error":"file exceeds the 10 MB limit","params":{"max":10}}`},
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
				if got := strings.TrimSpace(rec.Body.String()); got != tt.wantBody {
					t.Errorf("body = %s, want %s", got, tt.wantBody)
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
	req := httptest.NewRequest(http.MethodPost, "/api/spaces/my-space/equipments", strings.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code == http.StatusRequestEntityTooLarge {
		t.Fatalf("a body of exactly 1 MB got 413 (%s)", rec.Body.String())
	}
}
