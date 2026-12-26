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
		t.Errorf("serving the replaced photo: expected 404, got %d (%s)", rec.Code, rec.Body.String())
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
	if !strings.Contains(rec.Body.String(), "only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed") {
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

func putEquipmentPhotoFrom(t *testing.T, e *echo.Echo, equipmentID int, from string) *httptest.ResponseRecorder {
	t.Helper()
	body, _ := json.Marshal(map[string]string{"from": from})
	req := httptest.NewRequest(http.MethodPut, "/api/equipments/"+itoa(equipmentID)+"/photo", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

func mustPutEquipmentPhotoFrom(t *testing.T, e *echo.Echo, equipmentID int, from string) generated.FileInfo {
	t.Helper()
	rec := putEquipmentPhotoFrom(t, e, equipmentID, from)
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT photo from %q: expected 200, got %d (%s)", from, rec.Code, rec.Body.String())
	}
	var f generated.FileInfo
	if err := json.Unmarshal(rec.Body.Bytes(), &f); err != nil {
		t.Fatalf("decode PUT photo from response: %v", err)
	}
	return f
}

// "Use as the equipment's photo" copies one of the equipment's task or
// intervention photos: the copy is the equipment's own file, so deleting the
// original later changes nothing (doc/gui/photos.md, "Equipment photo").
func TestEquipmentPhoto_PutFromCopiesATaskPhoto(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	source := mustUploadTaskPhoto(t, e, taskID, "filter.png")

	copied := mustPutEquipmentPhotoFrom(t, e, eqID, source.Url)
	if copied.OriginalName != "filter.png" || copied.MimeType != "image/png" || copied.Size != int64(len(pngBytes)) || copied.Missing {
		t.Errorf("copied = %+v, want filter.png, image/png, %d bytes, not missing", copied, len(pngBytes))
	}
	if copied.Name == source.Name {
		t.Errorf("the copy kept the source's stored name %q", copied.Name)
	}
	if want := "/api/equipments/" + itoa(eqID) + "/photo/" + copied.Name; copied.Url != want {
		t.Errorf("url = %q, want %q", copied.Url, want)
	}
	if n := equipmentPhotoRows(t, h, eqID); n != 1 {
		t.Fatalf("equipment_photos has %d rows, want 1", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, eqID)); n != 1 {
		t.Fatalf("%d files in the photo directory, want 1", n)
	}

	// The copy is the equipment's own: the source is untouched, and serving
	// the copy answers the same bytes.
	if rec := request(e, http.MethodGet, source.Url); rec.Code != http.StatusOK {
		t.Errorf("serving the source after the copy: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	if listed := listTaskPhotos(t, e, taskID); len(listed) != 1 {
		t.Errorf("the task lists %d photos after the copy, want 1", len(listed))
	}
	rec := request(e, http.MethodGet, copied.Url)
	if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), pngBytes) {
		t.Errorf("serving the copy: got %d (%s), %d bytes, want 200, %d", rec.Code, rec.Body.String(), rec.Body.Len(), len(pngBytes))
	}
}

func TestEquipmentPhoto_PutFromCopiesAnInterventionPhoto(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)
	rec := uploadPhoto(t, e, invID, "before.png", pngBytes)
	if rec.Code != http.StatusCreated {
		t.Fatalf("upload intervention photo: got %d (%s)", rec.Code, rec.Body.String())
	}
	var source generated.FileInfo
	if err := json.Unmarshal(rec.Body.Bytes(), &source); err != nil {
		t.Fatalf("decode intervention photo: %v", err)
	}

	copied := mustPutEquipmentPhotoFrom(t, e, eqID, source.Url)
	if copied.OriginalName != "before.png" {
		t.Errorf("copied original_name = %q, want before.png", copied.OriginalName)
	}
	if want := "/api/equipments/" + itoa(eqID) + "/photo/" + copied.Name; copied.Url != want {
		t.Errorf("url = %q, want %q", copied.Url, want)
	}
	if n := equipmentPhotoRows(t, h, eqID); n != 1 {
		t.Errorf("equipment_photos has %d rows, want 1", n)
	}
}

// A photo set from another one replaces the photo there is, like an upload.
func TestEquipmentPhoto_PutFromReplacesThePreviousOne(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	source := mustUploadTaskPhoto(t, e, taskID, "filter.png")

	first := mustPutEquipmentPhoto(t, e, eqID, "old.png")
	second := mustPutEquipmentPhotoFrom(t, e, eqID, source.Url)
	if first.Name == second.Name {
		t.Fatalf("the replaced photo kept its address %q", first.Name)
	}
	if n := equipmentPhotoRows(t, h, eqID); n != 1 {
		t.Fatalf("equipment_photos has %d rows, want 1", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, eqID)); n != 1 {
		t.Fatalf("%d files in the photo directory, want 1", n)
	}
	if rec := request(e, http.MethodGet, first.Url); rec.Code != http.StatusNotFound {
		t.Errorf("serving the replaced photo: expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// `from` naming anything else than a photo of this equipment answers 400
// "Photo not found on this equipment", and stores nothing.
func TestEquipmentPhoto_PutFromRefusesWhatIsNotAPhotoOfThisEquipment(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	otherID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	otherTaskID := seedTask(t, h, otherID)
	otherPhoto := mustUploadTaskPhoto(t, e, otherTaskID, "other.png")
	ownPhoto := mustUploadTaskPhoto(t, e, taskID, "own.png")
	doc := decodeFile(t, uploadDoc(t, e, eqID, "manual.pdf", []byte("%PDF-1.4 manual")))

	// A photo of this equipment whose file is gone from disk.
	goneTaskID := seedTask(t, h, eqID)
	gonePhoto := mustUploadTaskPhoto(t, e, goneTaskID, "gone.png")
	if err := os.Remove(filepath.Join(baseDir, "files", "equipments", itoa(eqID), "tasks", itoa(goneTaskID), gonePhoto.Name)); err != nil {
		t.Fatalf("remove the task photo file: %v", err)
	}

	cases := []struct {
		name string
		from string
	}{
		{"a photo of another equipment's task", otherPhoto.Url},
		{"a document of this equipment", doc.Url},
		{"a malformed url", "not a url"},
		{"a task photo name that does not exist", "/api/tasks/" + itoa(taskID) + "/files/0123456789abcdef0123456789abcdef.png"},
		{"a task that does not exist", "/api/tasks/999/files/0123456789abcdef0123456789abcdef.png"},
		{"a photo whose file is gone", gonePhoto.Url},
		{"an empty from", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			rec := putEquipmentPhotoFrom(t, e, eqID, c.from)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("expected 400, got %d (%s)", rec.Code, rec.Body.String())
			}
			if !strings.Contains(rec.Body.String(), "Photo not found on this equipment") {
				t.Errorf("body %q does not say %q", rec.Body.String(), "Photo not found on this equipment")
			}
		})
	}

	// A body that is not JSON, and one without a from.
	for _, body := range []string{`{"from":`, `{"other": "x"}`} {
		rec := sendRaw(t, e, http.MethodPut, "/api/equipments/"+itoa(eqID)+"/photo", body)
		if rec.Code != http.StatusBadRequest {
			t.Errorf("body %s: expected 400, got %d (%s)", body, rec.Code, rec.Body.String())
		}
	}

	if n := equipmentPhotoRows(t, h, eqID); n != 0 {
		t.Errorf("equipment_photos has %d rows after the refusals, want 0", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, eqID)); n != 0 {
		t.Errorf("%d files in the photo directory after the refusals, want 0", n)
	}
	// The refused copies changed nothing of their sources.
	if rec := request(e, http.MethodGet, ownPhoto.Url); rec.Code != http.StatusOK {
		t.Errorf("serving the source after the refusals: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// equipmentAnswer is what the equipment's answers are read as in these tests:
// the photo is decoded as the File object of doc/file-storage.md.
type equipmentAnswer struct {
	ID    int                 `json:"id"`
	Name  string              `json:"name"`
	Photo *generated.FileInfo `json:"photo"`
}

func getEquipmentAnswer(t *testing.T, e *echo.Echo, id int) equipmentAnswer {
	t.Helper()
	rec := request(e, http.MethodGet, "/api/equipments/"+itoa(id))
	if rec.Code != http.StatusOK {
		t.Fatalf("get equipment: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var a equipmentAnswer
	if err := json.Unmarshal(rec.Body.Bytes(), &a); err != nil {
		t.Fatalf("decode equipment answer: %v", err)
	}
	return a
}

func listEquipmentAnswers(t *testing.T, e *echo.Echo) []equipmentAnswer {
	t.Helper()
	rec := request(e, http.MethodGet, "/api/spaces/my-space/equipments")
	if rec.Code != http.StatusOK {
		t.Fatalf("list equipments: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var list []equipmentAnswer
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
		t.Fatalf("decode equipments list: %v", err)
	}
	return list
}

// The equipment's answers carry its photo as `photo`, a File object, absent
// when it has none (doc/data-model.md, "Visual identity"). Its address
// changes with each new photo, so a browser never shows the old one.
func TestEquipmentAnswer_CarriesItsPhoto(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	if a := getEquipmentAnswer(t, e, id); a.Photo != nil {
		t.Fatalf("an equipment with no photo answers photo = %+v, want it absent", a.Photo)
	}
	if list := listEquipmentAnswers(t, e); len(list) != 1 || list[0].Photo != nil {
		t.Fatalf("the list answers %+v, want one equipment with no photo", list)
	}

	created := mustPutEquipmentPhoto(t, e, id, "engine.png")
	assertPhoto := func(a equipmentAnswer, want generated.FileInfo) {
		t.Helper()
		if a.Photo == nil {
			t.Fatalf("the answer carries no photo, want %+v", want)
		}
		if a.Photo.Name != want.Name || a.Photo.Url != want.Url || a.Photo.OriginalName != want.OriginalName || a.Photo.Missing {
			t.Errorf("photo = %+v, want the File %+v", a.Photo, want)
		}
	}
	assertPhoto(getEquipmentAnswer(t, e, id), created)
	if list := listEquipmentAnswers(t, e); len(list) != 1 {
		t.Fatalf("the list answers %d equipments, want 1", len(list))
	} else {
		assertPhoto(list[0], created)
	}

	// An edit answers the equipment with its photo too.
	rec := send(t, e, http.MethodPut, "/api/equipments/"+itoa(id), map[string]any{"name": "Renamed"})
	if rec.Code != http.StatusOK {
		t.Fatalf("update equipment: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var updated equipmentAnswer
	if err := json.Unmarshal(rec.Body.Bytes(), &updated); err != nil {
		t.Fatalf("decode update answer: %v", err)
	}
	assertPhoto(updated, created)

	// A new photo changes the address the answers carry.
	replaced := mustPutEquipmentPhoto(t, e, id, "new.png")
	if replaced.Url == created.Url {
		t.Fatalf("the new photo kept the address %q", created.Url)
	}
	assertPhoto(getEquipmentAnswer(t, e, id), replaced)

	// Removed, the answers carry no photo again.
	if rec := request(e, http.MethodDelete, "/api/equipments/"+itoa(id)+"/photo"); rec.Code != http.StatusNoContent {
		t.Fatalf("delete photo: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	if a := getEquipmentAnswer(t, e, id); a.Photo != nil {
		t.Errorf("after the delete the answer carries photo = %+v, want it absent", a.Photo)
	}
}
