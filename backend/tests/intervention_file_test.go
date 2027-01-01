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
	"github.com/vtellier/OpenMaintenance/internal/attachments"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// pngBytes is a minimal blob whose leading bytes sniff as image/png.
var pngBytes = append([]byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}, []byte("fake png body")...)

func seedTask(t *testing.T, h *handlers.Handler, equipmentID int) int {
	t.Helper()
	hours := 100
	task := &models.Task{EquipmentID: equipmentID, Name: "Oil change", HoursInterval: &hours}
	if err := db.CreateTask(h.DB, openSpace(t, h.DB).ID, task); err != nil {
		t.Fatalf("CreateTask: %v", err)
	}
	return task.ID
}

func seedIntervention(t *testing.T, h *handlers.Handler, equipmentID, taskID int) int {
	t.Helper()
	inv := &models.Intervention{TaskID: &taskID, EquipmentID: &equipmentID, Date: today()}
	if err := db.CreateIntervention(h.DB, openSpace(t, h.DB).ID, inv); err != nil {
		t.Fatalf("CreateIntervention: %v", err)
	}
	return inv.ID
}

func uploadPhoto(t *testing.T, e *echo.Echo, interventionID int, filename string, content []byte) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	part, err := w.CreateFormFile("file", filename)
	if err != nil {
		t.Fatalf("CreateFormFile: %v", err)
	}
	part.Write(content)
	w.Close()

	req := httptest.NewRequest(http.MethodPost,
		"/api/interventions/"+itoa(interventionID)+"/files", &body)
	req.Header.Set(echo.HeaderContentType, w.FormDataContentType())
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

func interventionPhotoDir(baseDir string, equipmentID, interventionID int) string {
	return filepath.Join(baseDir, "files", "equipments", itoa(equipmentID), "interventions", itoa(interventionID))
}

func TestInterventionFile_UploadListServeDelete(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)

	// Upload.
	rec := uploadPhoto(t, e, invID, "before.png", pngBytes)
	if rec.Code != http.StatusCreated {
		t.Fatalf("upload: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
	var created generated.FileInfo
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
		t.Fatalf("decode upload response: %v", err)
	}
	if created.OriginalName != "before.png" {
		t.Errorf("original_name = %q, want before.png", created.OriginalName)
	}
	if created.MimeType != "image/png" {
		t.Errorf("mime_type = %q, want image/png", created.MimeType)
	}
	if filepath.Ext(created.Name) != ".png" {
		t.Errorf("stored name %q should derive a .png extension", created.Name)
	}

	// File on disk.
	entries, _ := os.ReadDir(interventionPhotoDir(baseDir, eqID, invID))
	if len(entries) != 1 {
		t.Fatalf("expected 1 file on disk, got %d", len(entries))
	}

	// List.
	listReq := httptest.NewRequest(http.MethodGet,
		"/api/interventions/"+itoa(invID)+"/files", nil)
	listRec := httptest.NewRecorder()
	e.ServeHTTP(listRec, listReq)
	if listRec.Code != http.StatusOK {
		t.Fatalf("list: expected 200, got %d", listRec.Code)
	}
	var listed []generated.FileInfo
	json.Unmarshal(listRec.Body.Bytes(), &listed)
	if len(listed) != 1 {
		t.Fatalf("list: expected 1 file, got %d", len(listed))
	}

	// Serve (inline).
	getReq := httptest.NewRequest(http.MethodGet,
		"/api/interventions/"+itoa(invID)+"/files/"+created.Name, nil)
	getRec := httptest.NewRecorder()
	e.ServeHTTP(getRec, getReq)
	if getRec.Code != http.StatusOK {
		t.Fatalf("serve: expected 200, got %d", getRec.Code)
	}
	if !bytes.Equal(getRec.Body.Bytes(), pngBytes) {
		t.Errorf("served bytes differ from uploaded")
	}
	if cd := getRec.Header().Get("Content-Disposition"); cd != "inline" {
		t.Errorf("Content-Disposition = %q, want inline", cd)
	}

	// Delete.
	delReq := httptest.NewRequest(http.MethodDelete,
		"/api/interventions/"+itoa(invID)+"/files/"+created.Name, nil)
	delRec := httptest.NewRecorder()
	e.ServeHTTP(delRec, delReq)
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("delete: expected 204, got %d", delRec.Code)
	}

	entries, _ = os.ReadDir(interventionPhotoDir(baseDir, eqID, invID))
	if len(entries) != 0 {
		t.Errorf("file still on disk after delete")
	}
	rows, _ := attachments.New(h.DB, h.BaseDir).List(attachments.InterventionPhotos(eqID, invID))
	if len(rows) != 0 {
		t.Errorf("row still in DB after delete")
	}
}

func TestInterventionFile_RejectsNonImage(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)

	rec := uploadPhoto(t, e, invID, "manual.pdf", []byte("%PDF-1.4 not an image"))
	if rec.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("expected 415 for non-image, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// paddedPNG is a blob of exactly size bytes that sniffs as image/png, so an
// upload of it is judged on its size, never on its type.
func paddedPNG(size int) []byte {
	b := make([]byte, size)
	copy(b, pngBytes)
	return b
}

// storedFiles lists every file under the files/ tree. It ignores walk errors,
// and with them WalkDir's return value, on purpose: when the files/ directory
// was never created, no file was stored, which is what the caller asserts.
func storedFiles(baseDir string) []string {
	var stored []string
	filepath.WalkDir(filepath.Join(baseDir, "files"), func(p string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			stored = append(stored, p)
		}
		return nil
	})
	return stored
}

func listPhotos(t *testing.T, e *echo.Echo, interventionID int) []generated.FileInfo {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/api/interventions/"+itoa(interventionID)+"/files", nil)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("list: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var files []generated.FileInfo
	if err := json.Unmarshal(rec.Body.Bytes(), &files); err != nil {
		t.Fatalf("decode list response: %v", err)
	}
	return files
}

// Issue #137: a photo over the 10 MB cap is refused with a reason that states
// the limit. Nothing is stored: no row, no file on disk.
func TestInterventionFile_RefusesAPhotoOver10MB(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)

	rec := uploadPhoto(t, e, invID, "huge.png", paddedPNG(10<<20+1))
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("upload: expected 413, got %d (%s)", rec.Code, rec.Body.String())
	}
	if got, want := strings.TrimSpace(rec.Body.String()), `{"code":"file_too_large","error":"file exceeds the 10 MB limit","params":{"max":10}}`; got != want {
		t.Errorf("body = %s, want %s", got, want)
	}

	if listed := listPhotos(t, e, invID); len(listed) != 0 {
		t.Errorf("list: expected no photo after a refused upload, got %d", len(listed))
	}
	if stored := storedFiles(baseDir); len(stored) != 0 {
		t.Errorf("refused upload wrote files to disk: %v", stored)
	}
}

// Issue #137: the cap is inclusive. A photo of exactly 10 MB is accepted and
// listed.
func TestInterventionFile_AcceptsAPhotoOfExactly10MB(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)

	rec := uploadPhoto(t, e, invID, "big.png", paddedPNG(10<<20))
	if rec.Code != http.StatusCreated {
		t.Fatalf("upload: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}

	listed := listPhotos(t, e, invID)
	if len(listed) != 1 {
		t.Fatalf("list: expected 1 photo, got %d", len(listed))
	}
	if listed[0].OriginalName != "big.png" || listed[0].Size != 10485760 {
		t.Errorf("listed %q of %d bytes, want big.png of 10485760 bytes",
			listed[0].OriginalName, listed[0].Size)
	}
}

func TestInterventionFile_MissingIntervention(t *testing.T) {
	e, _, _ := newTestServer(t)

	rec := uploadPhoto(t, e, 999, "before.png", pngBytes)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for missing intervention, got %d", rec.Code)
	}
}

// A rejected upload must leave nothing behind: no file on disk, and no photo
// that a later intervention given that id would inherit (issue #92).
func TestInterventionFile_UploadToMissingInterventionLeavesNoPhoto(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)

	// A fresh DB hands out intervention id 1 next.
	const nextID = 1
	if rec := uploadPhoto(t, e, nextID, "before.png", pngBytes); rec.Code != http.StatusNotFound {
		t.Fatalf("upload: expected 404 for missing intervention, got %d", rec.Code)
	}

	var stored []string
	filepath.WalkDir(filepath.Join(baseDir, "files"), func(p string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			stored = append(stored, p)
		}
		return nil
	})
	if len(stored) != 0 {
		t.Errorf("rejected upload wrote files to disk: %v", stored)
	}

	invID := seedIntervention(t, h, eqID, taskID)
	if invID != nextID {
		t.Fatalf("precondition: expected the new intervention to get id %d, got %d", nextID, invID)
	}
	req := httptest.NewRequest(http.MethodGet, "/api/interventions/"+itoa(invID)+"/files", nil)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("list: expected 200, got %d", rec.Code)
	}
	var files []generated.FileInfo
	if err := json.Unmarshal(rec.Body.Bytes(), &files); err != nil {
		t.Fatalf("decode list: %v", err)
	}
	if len(files) != 0 {
		t.Errorf("new intervention inherited %d photo(s) from the rejected upload: %+v", len(files), files)
	}
}

// Every photo endpoint must stop at the 404 for a missing intervention, so the
// client gets that error alone, not followed by a second response (issue #92).
func TestInterventionFile_MissingInterventionAnswersOnly404(t *testing.T) {
	cases := []struct {
		name   string
		method string
		path   string
	}{
		{"upload", http.MethodPost, "/api/interventions/999/files"},
		{"list", http.MethodGet, "/api/interventions/999/files"},
		{"serve", http.MethodGet, "/api/interventions/999/files/a.png"},
		{"delete", http.MethodDelete, "/api/interventions/999/files/a.png"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			e, _, _ := newTestServer(t)

			var rec *httptest.ResponseRecorder
			if tc.method == http.MethodPost {
				rec = uploadPhoto(t, e, 999, "before.png", pngBytes)
			} else {
				rec = httptest.NewRecorder()
				e.ServeHTTP(rec, httptest.NewRequest(tc.method, tc.path, nil))
			}

			if rec.Code != http.StatusNotFound {
				t.Fatalf("expected 404, got %d", rec.Code)
			}
			body := rec.Body.String()
			dec := json.NewDecoder(strings.NewReader(body))
			var got map[string]string
			if err := dec.Decode(&got); err != nil || got["error"] != "Intervention not found" {
				t.Fatalf("expected the error {\"error\":\"Intervention not found\"}, got body %q", body)
			}
			if dec.More() {
				t.Errorf("expected the 404 error alone, got body %q", body)
			}
		})
	}
}

func TestInterventionFile_DeleteInterventionCascadesFiles(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)

	uploadPhoto(t, e, invID, "a.png", pngBytes)
	uploadPhoto(t, e, invID, "b.png", pngBytes)

	delReq := httptest.NewRequest(http.MethodDelete, "/api/interventions/"+itoa(invID), nil)
	delRec := httptest.NewRecorder()
	e.ServeHTTP(delRec, delReq)
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("delete intervention: expected 204, got %d", delRec.Code)
	}

	if _, err := os.Stat(interventionPhotoDir(baseDir, eqID, invID)); !os.IsNotExist(err) {
		t.Errorf("intervention photo dir should be removed after intervention delete")
	}
	rows, _ := attachments.New(h.DB, h.BaseDir).List(attachments.InterventionPhotos(eqID, invID))
	if len(rows) != 0 {
		t.Errorf("intervention_files rows should be gone after cascade")
	}
}

func TestInterventionFile_DeleteEquipmentCascadesFiles(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)

	uploadPhoto(t, e, invID, "a.png", pngBytes)

	delReq := httptest.NewRequest(http.MethodDelete, "/api/equipments/"+itoa(eqID), nil)
	delRec := httptest.NewRecorder()
	e.ServeHTTP(delRec, delReq)
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("delete equipment: expected 204, got %d", delRec.Code)
	}

	if _, err := os.Stat(filepath.Join(baseDir, "files", "equipments", itoa(eqID))); !os.IsNotExist(err) {
		t.Errorf("equipment files dir should be removed after equipment delete")
	}
	rows, _ := attachments.New(h.DB, h.BaseDir).List(attachments.InterventionPhotos(eqID, invID))
	if len(rows) != 0 {
		t.Errorf("intervention_files rows should be gone after equipment cascade")
	}
}

// uploadPhotoWithKey uploads a photo with an optional upload_key form field.
func uploadPhotoWithKey(t *testing.T, e *echo.Echo, interventionID int, filename string, content []byte, uploadKey string) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	part, err := w.CreateFormFile("file", filename)
	if err != nil {
		t.Fatalf("CreateFormFile: %v", err)
	}
	part.Write(content)
	if uploadKey != "" {
		if err := w.WriteField("upload_key", uploadKey); err != nil {
			t.Fatalf("WriteField: %v", err)
		}
	}
	w.Close()

	req := httptest.NewRequest(http.MethodPost,
		"/api/interventions/"+itoa(interventionID)+"/files", &body)
	req.Header.Set(echo.HeaderContentType, w.FormDataContentType())
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

// Issue #363: the upload of an intervention photo takes an optional
// upload_key, stored with the photo, answered in its File, and carried by a
// copy to another intervention. Try again in Log work compares keys instead
// of bytes, so a converted photo is not stored twice.
func TestInterventionFile_UploadKey(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)

	// Upload with an upload_key: the answer carries it.
	rec := uploadPhotoWithKey(t, e, invID, "before.png", pngBytes, "key-abc-123")
	if rec.Code != http.StatusCreated {
		t.Fatalf("upload: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
	var created generated.FileInfo
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
		t.Fatalf("decode upload response: %v", err)
	}
	if created.UploadKey == nil || *created.UploadKey != "key-abc-123" {
		t.Errorf("upload answer upload_key = %v, want key-abc-123", created.UploadKey)
	}

	// The list answers the key too.
	listed := listPhotos(t, e, invID)
	if len(listed) != 1 {
		t.Fatalf("list: expected 1 file, got %d", len(listed))
	}
	if listed[0].UploadKey == nil || *listed[0].UploadKey != "key-abc-123" {
		t.Errorf("listed upload_key = %v, want key-abc-123", listed[0].UploadKey)
	}

	// Upload without a key: the answer carries none.
	rec = uploadPhoto(t, e, invID, "other.png", pngBytes)
	if rec.Code != http.StatusCreated {
		t.Fatalf("upload without key: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
	var noKey generated.FileInfo
	if err := json.Unmarshal(rec.Body.Bytes(), &noKey); err != nil {
		t.Fatalf("decode upload response: %v", err)
	}
	if noKey.UploadKey != nil {
		t.Errorf("upload without key: upload_key = %v, want none", *noKey.UploadKey)
	}

	// A copy to another intervention carries the same key.
	second := seedIntervention(t, h, eqID, taskID)
	rec = copyPhoto(t, e, invID, created.Name, []int{second})
	copies := decode[[]generated.FileInfo](t, rec, http.StatusCreated)
	if len(copies) != 1 {
		t.Fatalf("copy: expected 1 file, got %d", len(copies))
	}
	if copies[0].UploadKey == nil || *copies[0].UploadKey != "key-abc-123" {
		t.Errorf("copy upload_key = %v, want key-abc-123", copies[0].UploadKey)
	}

	// The copy is listed on the target with the same key.
	listedSecond := listPhotos(t, e, second)
	if len(listedSecond) != 1 {
		t.Fatalf("list target: expected 1 file, got %d", len(listedSecond))
	}
	if listedSecond[0].UploadKey == nil || *listedSecond[0].UploadKey != "key-abc-123" {
		t.Errorf("target listed upload_key = %v, want key-abc-123", listedSecond[0].UploadKey)
	}
}

// Issue #363: the upload_key is stored and answered back, so it is kept
// short: 64 characters, well over the browser's random key.
func TestInterventionFile_UploadKeyTooLong(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	invID := seedIntervention(t, h, eqID, seedTask(t, h, eqID))

	rec := uploadPhotoWithKey(t, e, invID, "a.png", pngBytes, strings.Repeat("k", 65))
	if rec.Code != http.StatusBadRequest {
		t.Errorf("65 characters: expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}
	if n := countFiles(t, interventionPhotoDir(baseDir, eqID, invID)); n != 0 {
		t.Errorf("%d files remain after the refusal, want 0", n)
	}

	// Characters, not bytes: 64 of them pass whatever they are.
	rec = uploadPhotoWithKey(t, e, invID, "a.png", pngBytes, strings.Repeat("é", 64))
	if rec.Code != http.StatusCreated {
		t.Errorf("64 characters: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
}
