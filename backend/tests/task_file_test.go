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
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #26: photos attached to a task. They are kept under the task's
// equipment (files/equipments/{eq}/tasks/{task}/), served inline, and follow
// the rules of an intervention's photos: 10 MB, JPEG, PNG, WebP or GIF.

func uploadTaskPhoto(t *testing.T, e *echo.Echo, taskID int, filename string, content []byte) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	part, err := w.CreateFormFile("file", filename)
	if err != nil {
		t.Fatalf("CreateFormFile: %v", err)
	}
	part.Write(content)
	w.Close()

	req := httptest.NewRequest(http.MethodPost, "/api/tasks/"+itoa(taskID)+"/files", &body)
	req.Header.Set(echo.HeaderContentType, w.FormDataContentType())
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

// mustUploadTaskPhoto uploads a png and returns the created FileInfo.
func mustUploadTaskPhoto(t *testing.T, e *echo.Echo, taskID int, filename string) generated.FileInfo {
	t.Helper()
	return decodeFile(t, uploadTaskPhoto(t, e, taskID, filename, pngBytes))
}

func listTaskPhotos(t *testing.T, e *echo.Echo, taskID int) []generated.FileInfo {
	t.Helper()
	rec := request(e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"/files")
	if rec.Code != http.StatusOK {
		t.Fatalf("list task photos: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var files []generated.FileInfo
	if err := json.Unmarshal(rec.Body.Bytes(), &files); err != nil {
		t.Fatalf("decode photos list: %v", err)
	}
	return files
}

func taskPhotoDir(baseDir string, equipmentID, taskID int) string {
	return filepath.Join(baseDir, "files", "equipments", itoa(equipmentID), "tasks", itoa(taskID))
}

func taskPhotoRows(t *testing.T, h *handlers.Handler, taskID int) int {
	t.Helper()
	return countRows(t, h, `SELECT COUNT(*) FROM task_files WHERE task_id = ?`, taskID)
}

func TestTaskFile_UploadListServeDelete(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)

	created := mustUploadTaskPhoto(t, e, taskID, "filter.png")
	if created.OriginalName != "filter.png" || created.MimeType != "image/png" || created.Size != int64(len(pngBytes)) || created.Missing {
		t.Errorf("created = %+v, want filter.png, image/png, %d bytes, not missing", created, len(pngBytes))
	}
	if filepath.Ext(created.Name) != ".png" {
		t.Errorf("stored name %q should derive a .png extension", created.Name)
	}
	if want := "/api/tasks/" + itoa(taskID) + "/files/" + created.Name; created.Url != want {
		t.Errorf("url = %q, want %q", created.Url, want)
	}
	if entries, _ := os.ReadDir(taskPhotoDir(baseDir, eqID, taskID)); len(entries) != 1 {
		t.Fatalf("expected 1 file under the task's directory, got %d", len(entries))
	}

	if listed := listTaskPhotos(t, e, taskID); len(listed) != 1 || listed[0].Name != created.Name {
		t.Fatalf("list = %+v, want [%s]", listed, created.Name)
	}

	got := request(e, http.MethodGet, created.Url)
	if got.Code != http.StatusOK {
		t.Fatalf("serve: expected 200, got %d", got.Code)
	}
	if !bytes.Equal(got.Body.Bytes(), pngBytes) {
		t.Errorf("served bytes differ from the uploaded ones")
	}
	if ct := got.Header().Get("Content-Type"); ct != "image/png" {
		t.Errorf("Content-Type = %q, want image/png", ct)
	}
	if cd := got.Header().Get("Content-Disposition"); cd != "inline" {
		t.Errorf("Content-Disposition = %q, want inline", cd)
	}

	if rec := request(e, http.MethodDelete, created.Url); rec.Code != http.StatusNoContent {
		t.Fatalf("delete: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	if entries, _ := os.ReadDir(taskPhotoDir(baseDir, eqID, taskID)); len(entries) != 0 {
		t.Errorf("file still on disk after delete")
	}
	if n := taskPhotoRows(t, h, taskID); n != 0 {
		t.Errorf("%d row(s) still in task_files after delete", n)
	}
	if rec := request(e, http.MethodGet, created.Url); rec.Code != http.StatusNotFound {
		t.Errorf("serve after delete: expected 404, got %d", rec.Code)
	}
	if rec := request(e, http.MethodDelete, created.Url); rec.Code != http.StatusNotFound {
		t.Errorf("delete again: expected 404, got %d", rec.Code)
	}
}

// A task photo is not an intervention photo, and the two share no list.
func TestTaskFile_ListHoldsOnlyTheTasksOwnPhotos(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	otherTaskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)
	mustUploadTaskPhoto(t, e, taskID, "task.png")
	mustUploadTaskPhoto(t, e, otherTaskID, "other.png")
	uploadPhoto(t, e, invID, "intervention.png", pngBytes)

	listed := listTaskPhotos(t, e, taskID)
	if len(listed) != 1 || listed[0].OriginalName != "task.png" {
		t.Errorf("list = %+v, want only task.png", listed)
	}
	if photos := listPhotos(t, e, invID); len(photos) != 1 || photos[0].OriginalName != "intervention.png" {
		t.Errorf("the intervention's photos = %+v, want only intervention.png", photos)
	}
}

func TestTaskFile_RejectsANonImageAndStoresNothing(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	taskID := seedTask(t, h, seedEquipment(t, h))

	rec := uploadTaskPhoto(t, e, taskID, "manual.pdf", []byte("%PDF-1.4 not an image"))
	if rec.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("expected 415 for a non-image, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed") {
		t.Errorf("the refusal does not give the reason: %s", rec.Body.String())
	}
	if stored := storedFiles(baseDir); len(stored) != 0 {
		t.Errorf("rejected upload left files: %v", stored)
	}
	if n := taskPhotoRows(t, h, taskID); n != 0 {
		t.Errorf("rejected upload left %d row(s)", n)
	}
}

func TestTaskFile_SizeCapIs10MB(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	taskID := seedTask(t, h, seedEquipment(t, h))

	rec := uploadTaskPhoto(t, e, taskID, "big.png", paddedPNG(10<<20+1))
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 over the cap, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "10 MB") {
		t.Errorf("the refusal does not state the limit: %s", rec.Body.String())
	}
	if stored := storedFiles(baseDir); len(stored) != 0 {
		t.Errorf("oversized upload left files: %v", stored)
	}
	if n := taskPhotoRows(t, h, taskID); n != 0 {
		t.Errorf("oversized upload left %d row(s)", n)
	}

	if rec := uploadTaskPhoto(t, e, taskID, "exact.png", paddedPNG(10<<20)); rec.Code != http.StatusCreated {
		t.Errorf("exactly 10 MB: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// Every route stops at the 404 of a task that does not exist, with that
// answer alone, and an upload to it writes nothing.
func TestTaskFile_MissingTaskAnswersOnly404(t *testing.T) {
	cases := []struct {
		name   string
		method string
		path   string
	}{
		{"upload", http.MethodPost, "/api/tasks/999/files"},
		{"list", http.MethodGet, "/api/tasks/999/files"},
		{"serve", http.MethodGet, "/api/tasks/999/files/a.png"},
		{"delete", http.MethodDelete, "/api/tasks/999/files/a.png"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			e, _, baseDir := newTestServer(t)

			var rec *httptest.ResponseRecorder
			if tc.method == http.MethodPost {
				rec = uploadTaskPhoto(t, e, 999, "before.png", pngBytes)
			} else {
				rec = request(e, tc.method, tc.path)
			}

			if rec.Code != http.StatusNotFound {
				t.Fatalf("expected 404, got %d", rec.Code)
			}
			body := rec.Body.String()
			dec := json.NewDecoder(strings.NewReader(body))
			var got map[string]string
			if err := dec.Decode(&got); err != nil || got["error"] != "Task not found" {
				t.Fatalf("expected {\"error\":\"Task not found\"}, got body %q", body)
			}
			if dec.More() {
				t.Errorf("expected the 404 error alone, got body %q", body)
			}
			if stored := storedFiles(baseDir); len(stored) != 0 {
				t.Errorf("a request on a missing task wrote files: %v", stored)
			}
		})
	}
}

// A new task given the id of a task whose upload was refused inherits nothing.
func TestTaskFile_UploadToMissingTaskLeavesNoPhoto(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)

	const nextID = 1 // a fresh database hands out task id 1 next
	if rec := uploadTaskPhoto(t, e, nextID, "before.png", pngBytes); rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", rec.Code)
	}
	if id := seedTask(t, h, eqID); id != nextID {
		t.Fatalf("precondition: the new task got id %d, want %d", id, nextID)
	}
	if files := listTaskPhotos(t, e, nextID); len(files) != 0 {
		t.Errorf("the new task inherited %d photo(s): %+v", len(files), files)
	}
}

// {filename} only ever names a photo of this task: a value with ../ segments
// reaches no file elsewhere on disk (the database, another task's photo).
func TestTaskFile_RejectsPathTraversal(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	otherTaskID := seedTask(t, h, eqID)
	mustUploadTaskPhoto(t, e, taskID, "own.png")
	other := mustUploadTaskPhoto(t, e, otherTaskID, "other.png")

	dbFile := filepath.Join(baseDir, "maintenance.db")
	otherFile := filepath.Join(taskPhotoDir(baseDir, eqID, otherTaskID), other.Name)

	// files/equipments/{eq}/tasks/{task}/ is five levels below baseDir.
	names := []string{
		strings.Repeat("../", 5) + "maintenance.db",
		"../" + itoa(otherTaskID) + "/" + other.Name,
		other.Name, // another task's photo, by its plain name
	}

	// Through the router, the slashes percent-encoded so the value stays one
	// path segment.
	for _, name := range names {
		url := "/api/tasks/" + itoa(taskID) + "/files/" + strings.ReplaceAll(name, "/", "%2F")
		for _, method := range []string{http.MethodGet, http.MethodDelete} {
			if rec := request(e, method, url); rec.Code != http.StatusNotFound {
				t.Errorf("%s %s: expected 404, got %d", method, url, rec.Code)
			}
		}
	}
	// Straight into the handlers, with the raw value, whatever the router does.
	for _, name := range names {
		rec := httptest.NewRecorder()
		h.GetTaskFile(e.NewContext(httptest.NewRequest(http.MethodGet, "/", nil), rec), taskID, name, generated.GetTaskFileParams{})
		if rec.Code != http.StatusNotFound {
			t.Errorf("GetTaskFile(%q): expected 404, got %d", name, rec.Code)
		}
		rec = httptest.NewRecorder()
		h.DeleteTaskFile(e.NewContext(httptest.NewRequest(http.MethodDelete, "/", nil), rec), taskID, name)
		if rec.Code != http.StatusNotFound {
			t.Errorf("DeleteTaskFile(%q): expected 404, got %d", name, rec.Code)
		}
	}

	for _, f := range []string{dbFile, otherFile} {
		if _, err := os.Stat(f); err != nil {
			t.Errorf("%s should be untouched: %v", f, err)
		}
	}
	if n := taskPhotoRows(t, h, otherTaskID); n != 1 {
		t.Errorf("the other task should still have its photo row, got %d", n)
	}
}

// A photo whose row exists but whose bytes are gone from disk (issue #122).
func TestTaskFile_AMissingPhotoIsListedServes404AndCanBeDeleted(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	mustUploadTaskPhoto(t, e, taskID, "kept.png")
	gone := mustUploadTaskPhoto(t, e, taskID, "gone.png")
	removeFromDisk(t, filepath.Join(taskPhotoDir(baseDir, eqID, taskID), gone.Name))

	photos := byOriginalName(listTaskPhotos(t, e, taskID))
	if p := photos["kept.png"]; p.Missing || p.Size != int64(len(pngBytes)) {
		t.Errorf("present photo: missing=%v size=%d", p.Missing, p.Size)
	}
	if p := photos["gone.png"]; !p.Missing || p.Size != 0 {
		t.Errorf("absent photo: missing=%v size=%d, want missing=true size=0", p.Missing, p.Size)
	}
	if rec := request(e, http.MethodGet, gone.Url); rec.Code != http.StatusNotFound {
		t.Errorf("serve an absent photo: got %d, want 404", rec.Code)
	}
	if rec := request(e, http.MethodDelete, gone.Url); rec.Code != http.StatusNoContent {
		t.Errorf("delete an absent photo: got %d, want 204", rec.Code)
	}
	if n := taskPhotoRows(t, h, taskID); n != 1 {
		t.Errorf("rows after deleting the absent photo = %d, want 1", n)
	}
}

func TestTaskFile_DeleteTaskRemovesItsPhotosRowsAndDirectory(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	keptTaskID := seedTask(t, h, eqID)
	mustUploadTaskPhoto(t, e, taskID, "a.png")
	mustUploadTaskPhoto(t, e, taskID, "b.png")
	mustUploadTaskPhoto(t, e, keptTaskID, "kept.png")

	if rec := request(e, http.MethodDelete, "/api/tasks/"+itoa(taskID)); rec.Code != http.StatusNoContent {
		t.Fatalf("delete task: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	if _, err := os.Stat(taskPhotoDir(baseDir, eqID, taskID)); !os.IsNotExist(err) {
		t.Errorf("the task's photo directory should be removed")
	}
	if n := taskPhotoRows(t, h, taskID); n != 0 {
		t.Errorf("task_files rows of the deleted task = %d, want 0", n)
	}
	if entries, _ := os.ReadDir(taskPhotoDir(baseDir, eqID, keptTaskID)); len(entries) != 1 {
		t.Errorf("the other task should keep its photo on disk, got %d file(s)", len(entries))
	}
	if n := taskPhotoRows(t, h, keptTaskID); n != 1 {
		t.Errorf("the other task should keep its photo row, got %d", n)
	}
}

func TestTaskFile_DeleteEquipmentRemovesItsTasksPhotos(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	otherEqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	otherTaskID := seedTask(t, h, otherEqID)
	mustUploadTaskPhoto(t, e, taskID, "a.png")
	mustUploadTaskPhoto(t, e, otherTaskID, "kept.png")

	if rec := request(e, http.MethodDelete, "/api/equipments/"+itoa(eqID)); rec.Code != http.StatusNoContent {
		t.Fatalf("delete equipment: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	if _, err := os.Stat(filepath.Join(baseDir, "files", "equipments", itoa(eqID))); !os.IsNotExist(err) {
		t.Errorf("the equipment's files directory should be removed")
	}
	if n := taskPhotoRows(t, h, taskID); n != 0 {
		t.Errorf("task_files rows after the equipment cascade = %d, want 0", n)
	}
	if n := taskPhotoRows(t, h, otherTaskID); n != 1 {
		t.Errorf("another equipment's task photo rows = %d, want 1", n)
	}
}

// photo_count is on every task response, so a list shows a badge without
// fetching each task's photos.
func TestTaskFile_PhotoCountOnEveryTaskResponse(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	withPhotos := seedTask(t, h, eqID)
	without := seedTask(t, h, eqID)
	mustUploadTaskPhoto(t, e, withPhotos, "a.png")
	mustUploadTaskPhoto(t, e, withPhotos, "b.png")
	want := map[int]int{withPhotos: 2, without: 0}

	decodeTask := func(t *testing.T, rec *httptest.ResponseRecorder, wantCode int) models.Task {
		t.Helper()
		if rec.Code != wantCode {
			t.Fatalf("expected %d, got %d (%s)", wantCode, rec.Code, rec.Body.String())
		}
		var raw map[string]any
		json.Unmarshal(rec.Body.Bytes(), &raw)
		if _, ok := raw["photo_count"]; !ok {
			t.Errorf("photo_count missing from %s", rec.Body.String())
		}
		var task models.Task
		json.Unmarshal(rec.Body.Bytes(), &task)
		return task
	}
	checkList := func(t *testing.T, url string) {
		t.Helper()
		rec := request(e, http.MethodGet, url)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s: expected 200, got %d (%s)", url, rec.Code, rec.Body.String())
		}
		var raw []map[string]any
		json.Unmarshal(rec.Body.Bytes(), &raw)
		var tasks []models.Task
		json.Unmarshal(rec.Body.Bytes(), &tasks)
		if len(tasks) != len(want) {
			t.Fatalf("GET %s: expected %d tasks, got %d", url, len(want), len(tasks))
		}
		for i, task := range tasks {
			if _, ok := raw[i]["photo_count"]; !ok {
				t.Errorf("GET %s: photo_count missing from task %d", url, task.ID)
			}
			if task.PhotoCount != want[task.ID] {
				t.Errorf("GET %s: task %d photo_count = %d, want %d", url, task.ID, task.PhotoCount, want[task.ID])
			}
		}
	}

	t.Run("space list", func(t *testing.T) { checkList(t, "/api/spaces/"+openSpace(t, h.DB).Slug+"/tasks") })
	t.Run("equipment list", func(t *testing.T) { checkList(t, "/api/equipments/"+itoa(eqID)+"/tasks") })
	t.Run("get", func(t *testing.T) {
		for id, n := range want {
			if got := decodeTask(t, request(e, http.MethodGet, "/api/tasks/"+itoa(id)), 200).PhotoCount; got != n {
				t.Errorf("task %d photo_count = %d, want %d", id, got, n)
			}
		}
	})
	t.Run("create", func(t *testing.T) {
		body := map[string]any{"equipment_id": eqID, "name": "New", "months_interval": 6}
		rec := send(t, e, http.MethodPost, "/api/spaces/"+openSpace(t, h.DB).Slug+"/tasks", body)
		if got := decodeTask(t, rec, 201).PhotoCount; got != 0 {
			t.Errorf("photo_count of a new task = %d, want 0", got)
		}
	})
	t.Run("update", func(t *testing.T) {
		body := map[string]any{"equipment_id": eqID, "name": "Renamed", "months_interval": 6}
		rec := send(t, e, http.MethodPut, "/api/tasks/"+itoa(withPhotos), body)
		if got := decodeTask(t, rec, 200).PhotoCount; got != 2 {
			t.Errorf("photo_count after an update = %d, want 2", got)
		}
	})
	t.Run("after a delete", func(t *testing.T) {
		photos := listTaskPhotos(t, e, withPhotos)
		if rec := request(e, http.MethodDelete, photos[0].Url); rec.Code != http.StatusNoContent {
			t.Fatalf("delete photo: expected 204, got %d", rec.Code)
		}
		if got := decodeTask(t, request(e, http.MethodGet, "/api/tasks/"+itoa(withPhotos)), 200).PhotoCount; got != 1 {
			t.Errorf("photo_count after deleting a photo = %d, want 1", got)
		}
	})
}

// Issue #26: the backup archive holds the task photos with the database, and
// the archived database still references them.
func TestTaskFile_BackupArchiveHoldsTaskPhotos(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	photo := mustUploadTaskPhoto(t, e, taskID, "a.png")

	// Restart the app with backups enabled: the backup runs at startup.
	h.DB.Close()
	backupDir := filepath.Join(baseDir, "backups")
	database, err := db.InitDB(filepath.Join(baseDir, "maintenance.db"), "test", db.BackupConfig{Enabled: true, Path: backupDir, Keep: 7})
	if err != nil {
		t.Fatalf("InitDB with backup: %v", err)
	}
	database.Close()

	entries, err := readBackupArchive(onlyBackup(t, backupDir))
	if err != nil {
		t.Fatalf("read archive: %v", err)
	}
	name := "files/equipments/" + itoa(eqID) + "/tasks/" + itoa(taskID) + "/" + photo.Name
	if got, ok := entries[name]; !ok || !bytes.Equal(got, pngBytes) {
		t.Errorf("the archive holds %v, want %s with the photo's bytes", entryNames(entries), name)
	}
	var n int
	if err := openArchivedDB(t, entries["maintenance.db"]).QueryRow(`SELECT COUNT(*) FROM task_files WHERE task_id = ?`, taskID).Scan(&n); err != nil || n != 1 {
		t.Errorf("archived db has %d task_files rows (%v), want 1", n, err)
	}
}
