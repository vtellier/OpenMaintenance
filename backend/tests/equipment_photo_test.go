package tests

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
)

// Issue #317, slice 1: the photo of an equipment (doc/file-storage.md,
// "Equipment photo"). One photo at most, kept under files/equipments/{id}/photo/,
// uploaded with PUT (replacing the one there is), served inline, removed with
// DELETE — 204 also when there is none.

func uploadEquipmentPhoto(t *testing.T, e *echo.Echo, equipmentID int, filename string, content []byte) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	part, err := w.CreateFormFile("file", filename)
	if err != nil {
		t.Fatalf("CreateFormFile: %v", err)
	}
	part.Write(content)
	w.Close()

	req := httptest.NewRequest(http.MethodPut, "/api/equipments/"+itoa(equipmentID)+"/photo", &body)
	req.Header.Set(echo.HeaderContentType, w.FormDataContentType())
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

// mustPutEquipmentPhoto uploads a png and returns the answered File; a PUT
// answers 200, not the 201 of a POST upload.
func mustPutEquipmentPhoto(t *testing.T, e *echo.Echo, equipmentID int, filename string) generated.FileInfo {
	t.Helper()
	rec := uploadEquipmentPhoto(t, e, equipmentID, filename, pngBytes)
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT photo: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var f generated.FileInfo
	if err := json.Unmarshal(rec.Body.Bytes(), &f); err != nil {
		t.Fatalf("decode PUT photo response: %v", err)
	}
	return f
}

func equipmentPhotoDir(baseDir string, equipmentID int) string {
	return filepath.Join(baseDir, "files", "equipments", itoa(equipmentID), "photo")
}

func equipmentPhotoRows(t *testing.T, h *handlers.Handler, equipmentID int) int {
	t.Helper()
	return countRows(t, h, `SELECT COUNT(*) FROM equipment_photos WHERE equipment_id = ?`, equipmentID)
}

func TestEquipmentPhoto_UploadServeDelete(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)

	created := mustPutEquipmentPhoto(t, e, id, "engine.png")
	if created.OriginalName != "engine.png" || created.MimeType != "image/png" || created.Size != int64(len(pngBytes)) || created.Missing {
		t.Errorf("created = %+v, want engine.png, image/png, %d bytes, not missing", created, len(pngBytes))
	}
	if filepath.Ext(created.Name) != ".png" {
		t.Errorf("stored name %q should derive a .png extension", created.Name)
	}
	if want := "/api/equipments/" + itoa(id) + "/photo/" + created.Name; created.Url != want {
		t.Errorf("url = %q, want %q", created.Url, want)
	}
	if n := equipmentPhotoRows(t, h, id); n != 1 {
		t.Fatalf("equipment_photos has %d rows, want 1", n)
	}
	if entries, _ := os.ReadDir(equipmentPhotoDir(baseDir, id)); len(entries) != 1 {
		t.Fatalf("expected 1 file under the equipment's photo directory, got %d", len(entries))
	}

	// Served inline, so a page can display it.
	rec := request(e, http.MethodGet, created.Url)
	if rec.Code != http.StatusOK {
		t.Fatalf("serve: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Content-Disposition"); got != "inline" {
		t.Errorf("Content-Disposition = %q, want inline", got)
	}
	if got := rec.Header().Get("Content-Type"); got != "image/png" {
		t.Errorf("Content-Type = %q, want image/png", got)
	}
	if !bytes.Equal(rec.Body.Bytes(), pngBytes) {
		t.Errorf("served %d bytes, want the %d uploaded", rec.Body.Len(), len(pngBytes))
	}

	// DELETE removes the row and the file, and answers 204 again when there
	// is none.
	rec = request(e, http.MethodDelete, "/api/equipments/"+itoa(id)+"/photo")
	if rec.Code != http.StatusNoContent {
		t.Fatalf("delete: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	if n := equipmentPhotoRows(t, h, id); n != 0 {
		t.Errorf("equipment_photos has %d rows after the delete, want 0", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 0 {
		t.Errorf("%d files remain in the photo directory after the delete, want 0", n)
	}
	rec = request(e, http.MethodDelete, "/api/equipments/"+itoa(id)+"/photo")
	if rec.Code != http.StatusNoContent {
		t.Errorf("delete with no photo: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// A new photo replaces the one there is: the old row and file go away, and
// the address changes, so a browser never shows the old one.
func TestEquipmentPhoto_UploadReplacesThePreviousOne(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)

	first := mustPutEquipmentPhoto(t, e, id, "old.png")
	second := mustPutEquipmentPhoto(t, e, id, "new.png")
	if first.Name == second.Name {
		t.Fatalf("the replaced photo kept its address %q", first.Name)
	}
	if n := equipmentPhotoRows(t, h, id); n != 1 {
		t.Fatalf("equipment_photos has %d rows after two uploads, want 1", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 1 {
		t.Fatalf("%d files in the photo directory after two uploads, want 1", n)
	}
	if rec := request(e, http.MethodGet, first.Url); rec.Code != http.StatusNotFound {
		t.Errorf("serving the replaced photo: expected 404, got %d", rec.Code)
	}
	if rec := request(e, http.MethodGet, second.Url); rec.Code != http.StatusOK {
		t.Errorf("serving the new photo: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// The photo kind's rules are the other photo kinds': 10 MB, JPEG, PNG, WebP
// or GIF, sniffed from the bytes.
func TestEquipmentPhoto_RefusesWhatOtherPhotosRefuse(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	rec := uploadEquipmentPhoto(t, e, id, "notes.txt", []byte("not an image"))
	if rec.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("text upload: expected 415, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "only JPEG, PNG, WebP and GIF images are allowed") {
		t.Errorf("text upload: body %q does not state the allowed types", rec.Body.String())
	}

	rec = uploadEquipmentPhoto(t, e, id, "huge.png", make([]byte, 10<<20+1))
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("over-cap upload: expected 413, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "file exceeds the 10 MB limit") {
		t.Errorf("over-cap upload: body %q does not state the limit", rec.Body.String())
	}

	if n := equipmentPhotoRows(t, h, id); n != 0 {
		t.Errorf("equipment_photos has %d rows after the refusals, want 0", n)
	}
}

// Every route names the equipment first: one that does not exist (or is not
// in the caller's space) answers 404 before anything is read or written.
func TestEquipmentPhoto_UnknownEquipment(t *testing.T) {
	e, _, _ := newTestServer(t)

	rec := uploadEquipmentPhoto(t, e, 999, "engine.png", pngBytes)
	if rec.Code != http.StatusNotFound {
		t.Errorf("PUT: expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}
	rec = request(e, http.MethodGet, "/api/equipments/999/photo/abc.png")
	if rec.Code != http.StatusNotFound {
		t.Errorf("GET: expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}
	rec = request(e, http.MethodDelete, "/api/equipments/999/photo")
	if rec.Code != http.StatusNotFound {
		t.Errorf("DELETE: expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// A photo whose row exists but whose file is gone is served as 404 and can
// still be deleted.
func TestEquipmentPhoto_MissingFile(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)
	seedEquipmentPhoto(t, h, baseDir, id)
	if err := os.Remove(filepath.Join(equipmentPhotoDir(baseDir, id), "a.jpg")); err != nil {
		t.Fatalf("remove the photo file: %v", err)
	}

	rec := request(e, http.MethodGet, "/api/equipments/"+itoa(id)+"/photo/a.jpg")
	if rec.Code != http.StatusNotFound {
		t.Errorf("serve a missing file: expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}
	rec = request(e, http.MethodDelete, "/api/equipments/"+itoa(id)+"/photo")
	if rec.Code != http.StatusNoContent {
		t.Errorf("delete a missing file: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	if n := equipmentPhotoRows(t, h, id); n != 0 {
		t.Errorf("equipment_photos has %d rows after the delete, want 0", n)
	}
}
