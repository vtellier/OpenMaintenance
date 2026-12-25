package tests

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #316 (slice 2): the batch log's answer carries an `undo` token, and
// POST /api/spaces/{slug}/interventions/undo takes it back as it is, deletes
// the jobs with their photos and puts back what they changed (doc/data-model.md,
// "Logging several jobs"; doc/gui/interventions.md, "Undo"). These tests pin
// the token's shape, the 204 that puts everything back, and each reason an
// undo is refused: a job edited or deleted, a reading, a set-aside or an
// expiry date no longer what the batch left (409), an id outside the space
// (404).

// undoFixture is a server with a batch logged whose jobs raised an equipment's
// reading, cleared an expiry task's current expiry date and ended a set-aside,
// and the undo token the batch answered.
type undoFixture struct {
	e       *echo.Echo
	h       *handlers.Handler
	baseDir string
	// eqID is hour-tracked, reading 100 before the batch, 150 after; plainEqID
	// carries the set-aside task and no reading.
	eqID, plainEqID                   int
	taskID, expiryTaskID, asideTaskID int
	jobIDs                            []int
	jobEquipments                     []int
	token                             json.RawMessage
	eqBefore                          models.Equipment
}

// logUndoableBatch logs a batch of three jobs that between them touch every
// side effect an undo puts back, and returns the fixture with the token.
func logUndoableBatch(t *testing.T) *undoFixture {
	t.Helper()
	e, h, baseDir := newTestServer(t)
	useTestClock(h)
	f := &undoFixture{e: e, h: h, baseDir: baseDir}
	f.eqID = seedHourEquipment(t, h, 100, 72*time.Hour)
	f.plainEqID = seedEquipment(t, h)
	f.eqBefore = (&meterFixture{t: t, e: e}).equipment(f.eqID)

	taskA := createTaskJSON(t, e, map[string]any{"equipment_id": f.eqID, "name": "Oil change", "months_interval": 6})
	expiry := createTaskJSON(t, e, map[string]any{
		"equipment_id": f.eqID, "name": "CO2 cartridge", "kind": "expiry", "current_expiry_date": day(30),
	})
	aside := createTaskJSON(t, e, map[string]any{"equipment_id": f.plainEqID, "name": "Bilge check", "months_interval": 1})
	f.taskID = int(taskA["id"].(float64))
	f.expiryTaskID = int(expiry["id"].(float64))
	f.asideTaskID = int(aside["id"].(float64))

	expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(f.asideTaskID)+"/set-aside?today="+day(0), map[string]any{
		"reason": "part", "note": "Propeller", "since": day(-2),
	}), http.StatusOK, "set aside")

	rec := batchPost(t, e, []map[string]any{
		{"task_id": f.taskID, "date": day(0), "hours_at": 150},
		{"task_id": f.expiryTaskID, "date": day(0), "expiry_date": day(400)},
		{"task_id": f.asideTaskID, "date": day(0)},
	})
	var answer struct {
		Interventions []models.Intervention `json:"interventions"`
		Undo          json.RawMessage       `json:"undo"`
	}
	if rec.Code != http.StatusCreated {
		t.Fatalf("batch log: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &answer); err != nil {
		t.Fatalf("decode batch answer: %v (%s)", err, rec.Body.String())
	}
	if len(answer.Undo) == 0 {
		t.Fatalf("the batch answer carries no undo token: %s", rec.Body.String())
	}
	f.token = answer.Undo
	for _, inv := range answer.Interventions {
		f.jobIDs = append(f.jobIDs, inv.ID)
		f.jobEquipments = append(f.jobEquipments, *inv.EquipmentID)
	}
	return f
}

// undoPost sends an undo token back as it is to the undo route of a space.
func undoPost(t *testing.T, e *echo.Echo, slug string, token json.RawMessage) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/spaces/"+slug+"/interventions/undo", bytes.NewReader(token))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

// batchToken logs a batch and returns the undo token its answer carries.
func batchToken(t *testing.T, e *echo.Echo, jobs []map[string]any) json.RawMessage {
	t.Helper()
	rec := batchPost(t, e, jobs)
	if rec.Code != http.StatusCreated {
		t.Fatalf("batch log: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
	var answer struct {
		Undo json.RawMessage `json:"undo"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &answer); err != nil {
		t.Fatalf("decode batch answer: %v (%s)", err, rec.Body.String())
	}
	if len(answer.Undo) == 0 {
		t.Fatalf("the batch answer carries no undo token: %s", rec.Body.String())
	}
	return answer.Undo
}

// undoTokenView is the undo token as the tests read it: before and after as
// plain maps, so each field can be asserted by name.
type undoTokenView struct {
	Interventions []struct {
		ID        int    `json:"id"`
		UpdatedAt string `json:"updated_at"`
	} `json:"interventions"`
	Equipments []struct {
		ID     int            `json:"id"`
		Before map[string]any `json:"before"`
		After  map[string]any `json:"after"`
	} `json:"equipments"`
	Tasks []struct {
		ID     int            `json:"id"`
		Before map[string]any `json:"before"`
		After  map[string]any `json:"after"`
	} `json:"tasks"`
}

func decodeUndo(t *testing.T, raw json.RawMessage) undoTokenView {
	t.Helper()
	var view undoTokenView
	if err := json.Unmarshal(raw, &view); err != nil {
		t.Fatalf("decode undo token: %v (%s)", err, raw)
	}
	return view
}

// undoEntry finds the before/after pair of the entry naming id in list.
func undoEntry(t *testing.T, what string, list []struct {
	ID     int            `json:"id"`
	Before map[string]any `json:"before"`
	After  map[string]any `json:"after"`
}, id int) (map[string]any, map[string]any) {
	t.Helper()
	for _, e := range list {
		if e.ID == id {
			return e.Before, e.After
		}
	}
	t.Fatalf("no %s entry for id %d in the undo token", what, id)
	return nil, nil
}

// tokenTime parses a timestamp field of a token map.
func tokenTime(t *testing.T, m map[string]any, field string) time.Time {
	t.Helper()
	s, ok := m[field].(string)
	if !ok || s == "" {
		t.Fatalf("token field %s = %v, want a timestamp", field, m[field])
	}
	instant, err := time.Parse(time.RFC3339Nano, s)
	if err != nil {
		t.Fatalf("token field %s = %q, not a timestamp: %v", field, s, err)
	}
	return instant
}

// The batch answer carries an undo token: the ids of the new interventions
// with the updated_at the batch left, and every equipment and task the jobs
// touched, with its reading, freshness, set-aside and expiry date before and
// after (doc/data-model.md, "Logging several jobs").
func TestBatchLog_AnswerCarriesAnUndo(t *testing.T) {
	f := logUndoableBatch(t)
	undo := decodeUndo(t, f.token)

	if len(undo.Interventions) != len(f.jobIDs) {
		t.Fatalf("undo.interventions = %d, want the %d jobs logged", len(undo.Interventions), len(f.jobIDs))
	}
	for i, id := range f.jobIDs {
		if undo.Interventions[i].ID != id {
			t.Errorf("undo.interventions[%d].id = %d, want %d (the request's order)", i, undo.Interventions[i].ID, id)
		}
		if undo.Interventions[i].UpdatedAt == "" {
			t.Errorf("undo.interventions[%d] has no updated_at", i)
		}
	}

	// Every equipment the jobs touched, before and after.
	if len(undo.Equipments) != 2 {
		t.Fatalf("undo.equipments = %d entries, want the 2 equipments the jobs touched", len(undo.Equipments))
	}
	before, after := undoEntry(t, "equipment", undo.Equipments, f.eqID)
	if before["hours"] != 100.0 || after["hours"] != 150.0 {
		t.Errorf("reading before/after = %v/%v, want 100/150", before["hours"], after["hours"])
	}
	if !tokenTime(t, before, "hours_updated_at").Equal(*f.eqBefore.HoursUpdatedAt) {
		t.Errorf("freshness before = %v, want the one before the batch, %v", before["hours_updated_at"], f.eqBefore.HoursUpdatedAt)
	}
	if tokenTime(t, after, "hours_updated_at").Equal(*f.eqBefore.HoursUpdatedAt) {
		t.Errorf("freshness after = %v, want it moved by the raised reading", after["hours_updated_at"])
	}
	// The plain equipment was touched but changed nothing: before equals after.
	before, after = undoEntry(t, "equipment", undo.Equipments, f.plainEqID)
	if !reflect.DeepEqual(before, after) {
		t.Errorf("plain equipment before/after = %v/%v, want equal (nothing changed on it)", before, after)
	}

	// Every task the jobs touched, before and after.
	if len(undo.Tasks) != 3 {
		t.Fatalf("undo.tasks = %d entries, want the 3 tasks the jobs touched", len(undo.Tasks))
	}
	before, after = undoEntry(t, "task", undo.Tasks, f.taskID)
	if !reflect.DeepEqual(before, after) {
		t.Errorf("interval task before/after = %v/%v, want equal (nothing changed on it)", before, after)
	}
	before, after = undoEntry(t, "task", undo.Tasks, f.expiryTaskID)
	if before["current_expiry_date"] != day(30) || after["current_expiry_date"] != nil {
		t.Errorf("expiry date before/after = %v/%v, want %s/none", before["current_expiry_date"], after["current_expiry_date"], day(30))
	}
	before, after = undoEntry(t, "task", undo.Tasks, f.asideTaskID)
	sa, _ := before["set_aside"].(map[string]any)
	if sa == nil || sa["reason"] != "part" || sa["since"] != day(-2) {
		t.Errorf("set_aside before = %v, want the part set-aside since %s", before["set_aside"], day(-2))
	}
	if after["set_aside"] != nil {
		t.Errorf("set_aside after = %v, want none once the work is logged", after["set_aside"])
	}
}

// The undo takes the token back as it is, deletes the jobs with their photos
// and puts back what they changed: the reading and its freshness, the current
// expiry date, the set-aside.
func TestUndoBatch_PutsEverythingBack(t *testing.T) {
	f := logUndoableBatch(t)
	// Photos on two of the jobs, sent after the batch as the GUI sends them.
	expectJSON(t, uploadPhoto(t, f.e, f.jobIDs[0], "one.png", pngBytes), http.StatusCreated, "photo on the first job")
	expectJSON(t, uploadPhoto(t, f.e, f.jobIDs[2], "two.png", pngBytes), http.StatusCreated, "photo on the last job")

	rec := undoPost(t, f.e, "my-space", f.token)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("undo: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	if list := listSpaceInterventions(t, f.e); len(list) != 0 {
		t.Errorf("interventions after the undo = %d, want 0", len(list))
	}
	for i, id := range f.jobIDs {
		var n int
		if err := f.h.DB.QueryRow("SELECT COUNT(*) FROM intervention_files WHERE intervention_id = ?", id).Scan(&n); err != nil {
			t.Fatalf("count the photo rows of job %d: %v", id, err)
		}
		if n != 0 {
			t.Errorf("photo rows left on job %d: %d, want 0", id, n)
		}
		dir := interventionPhotoDir(f.baseDir, f.jobEquipments[i], id)
		if _, err := os.Stat(dir); !os.IsNotExist(err) {
			t.Errorf("photo directory of job %d still on disk: %s", id, dir)
		}
	}

	after := (&meterFixture{t: t, e: f.e}).equipment(f.eqID)
	assertReading(t, after, 100)
	assertFreshnessUnchanged(t, f.eqBefore, after)

	var current sql.NullString
	if err := f.h.DB.QueryRow("SELECT current_expiry_date FROM tasks WHERE id = ?", f.expiryTaskID).Scan(&current); err != nil {
		t.Fatalf("read the expiry task: %v", err)
	}
	if !current.Valid || current.String != day(30) {
		t.Errorf("current_expiry_date = %q, want %s back", current.String, day(30))
	}

	task := expectJSON(t, send(t, f.e, http.MethodGet, "/api/tasks/"+itoa(f.asideTaskID)+"?today="+day(0), nil), http.StatusOK, "read the aside task")
	sa := setAsideOf(task)
	if sa == nil || sa["reason"] != "part" || sa["note"] != "Propeller" || sa["since"] != day(-2) {
		t.Errorf("set_aside = %v, want the part set-aside back", sa)
	}
}

// Issue #323 (slice 4): the web client round-trips the token through
// JavaScript Dates, which keep milliseconds only and truncate the rest. The
// undo must still hold when the token comes back at that precision
// (doc/data-model.md, "Logging several jobs": the client sends it back as it
// is).
func TestUndoBatch_TokenBackAtMillisecondPrecision(t *testing.T) {
	f := logUndoableBatch(t)
	rec := undoPost(t, f.e, "my-space", tokenAtMillisecondPrecision(t, f.token))
	if rec.Code != http.StatusNoContent {
		t.Fatalf("undo with the token back at millisecond precision: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	if list := listSpaceInterventions(t, f.e); len(list) != 0 {
		t.Errorf("interventions after the undo = %d, want 0", len(list))
	}
	assertReading(t, (&meterFixture{t: t, e: f.e}).equipment(f.eqID), 100)
}

// tokenAtMillisecondPrecision re-encodes a token as a web client sends it
// back: every timestamp through a JavaScript Date, which keeps milliseconds
// only and truncates the rest.
func tokenAtMillisecondPrecision(t *testing.T, token json.RawMessage) json.RawMessage {
	t.Helper()
	var v any
	if err := json.Unmarshal(token, &v); err != nil {
		t.Fatalf("decode the token: %v", err)
	}
	truncateTimestampsToMilliseconds(v)
	return mustJSON(t, v)
}

func truncateTimestampsToMilliseconds(v any) {
	switch x := v.(type) {
	case map[string]any:
		for k, val := range x {
			if s, ok := val.(string); ok && strings.Contains(s, "T") {
				if parsed, err := time.Parse(time.RFC3339Nano, s); err == nil {
					x[k] = parsed.Truncate(time.Millisecond).Format("2006-01-02T15:04:05.000Z07:00")
					continue
				}
			}
			truncateTimestampsToMilliseconds(val)
		}
	case []any:
		for _, item := range x {
			truncateTimestampsToMilliseconds(item)
		}
	}
}

// A job edited since the batch refuses the undo: nothing is deleted, nothing
// is put back.
func TestUndoBatch_RefusedWhenAJobWasEdited(t *testing.T) {
	f := logUndoableBatch(t)
	expectJSON(t, send(t, f.e, http.MethodPut, "/api/interventions/"+itoa(f.jobIDs[0]), map[string]any{
		"task_id": f.taskID, "date": day(0), "hours_at": 150, "comments": "edited",
	}), http.StatusOK, "edit the first job")

	rec := undoPost(t, f.e, "my-space", f.token)
	answer := expectJSON(t, rec, http.StatusConflict, "undo after an edit")
	if answer["error"] != "Something changed since" {
		t.Errorf("error = %q, want %q", answer["error"], "Something changed since")
	}

	job := expectJSON(t, send(t, f.e, http.MethodGet, "/api/interventions/"+itoa(f.jobIDs[0]), nil), http.StatusOK, "read the edited job")
	if job["comments"] != "edited" {
		t.Errorf("comments = %v, want the edit kept", job["comments"])
	}
	assertReading(t, (&meterFixture{t: t, e: f.e}).equipment(f.eqID), 150)
}

// A job deleted since the batch refuses the undo, and the jobs left are not
// touched.
func TestUndoBatch_RefusedWhenAJobWasDeleted(t *testing.T) {
	f := logUndoableBatch(t)
	expectJSON(t, send(t, f.e, http.MethodDelete, "/api/interventions/"+itoa(f.jobIDs[0]), nil), http.StatusNoContent, "delete the first job")

	rec := undoPost(t, f.e, "my-space", f.token)
	answer := expectJSON(t, rec, http.StatusConflict, "undo after a delete")
	if answer["error"] != "Something changed since" {
		t.Errorf("error = %q, want %q", answer["error"], "Something changed since")
	}

	if list := listSpaceInterventions(t, f.e); len(list) != 2 {
		t.Errorf("interventions after the refused undo = %d, want the 2 left", len(list))
	}
	assertReading(t, (&meterFixture{t: t, e: f.e}).equipment(f.eqID), 150)
}

// A reading no longer what the batch left refuses the undo: a later reading,
// even one that only refreshed the freshness, and a higher one from another
// job.
func TestUndoBatch_RefusedWhenTheReadingMoved(t *testing.T) {
	t.Run("the same reading confirmed since", func(t *testing.T) {
		f := logUndoableBatch(t)
		expectJSON(t, putHours(t, f.e, f.eqID, 150), http.StatusOK, "confirm the reading")

		rec := undoPost(t, f.e, "my-space", f.token)
		expectJSON(t, rec, http.StatusConflict, "undo after a later reading")
		assertReading(t, (&meterFixture{t: t, e: f.e}).equipment(f.eqID), 150)
		if list := listSpaceInterventions(t, f.e); len(list) != 3 {
			t.Errorf("interventions after the refused undo = %d, want the 3 logged", len(list))
		}
	})
	t.Run("a higher reading from another job", func(t *testing.T) {
		f := logUndoableBatch(t)
		expectJSON(t, send(t, f.e, http.MethodPost, "/api/spaces/my-space/interventions", map[string]any{
			"task_id": f.taskID, "date": day(0), "hours_at": 200,
		}), http.StatusCreated, "log a later job")

		rec := undoPost(t, f.e, "my-space", f.token)
		expectJSON(t, rec, http.StatusConflict, "undo after a higher reading")
		assertReading(t, (&meterFixture{t: t, e: f.e}).equipment(f.eqID), 200)
		if list := listSpaceInterventions(t, f.e); len(list) != 4 {
			t.Errorf("interventions after the refused undo = %d, want the 4 logged", len(list))
		}
	})
}

// A set-aside no longer what the batch left refuses the undo.
func TestUndoBatch_RefusedWhenTheSetAsideMoved(t *testing.T) {
	f := logUndoableBatch(t)
	// The batch ended this set-aside; a new one since refuses the undo.
	expectJSON(t, send(t, f.e, http.MethodPut, "/api/tasks/"+itoa(f.asideTaskID)+"/set-aside?today="+day(0), map[string]any{
		"reason": "moment", "since": day(0),
	}), http.StatusOK, "set the task aside again")

	rec := undoPost(t, f.e, "my-space", f.token)
	expectJSON(t, rec, http.StatusConflict, "undo after the set-aside moved")

	task := expectJSON(t, send(t, f.e, http.MethodGet, "/api/tasks/"+itoa(f.asideTaskID)+"?today="+day(0), nil), http.StatusOK, "read the aside task")
	if sa := setAsideOf(task); sa == nil || sa["reason"] != "moment" {
		t.Errorf("set_aside = %v, want the new moment one kept", sa)
	}
	if list := listSpaceInterventions(t, f.e); len(list) != 3 {
		t.Errorf("interventions after the refused undo = %d, want the 3 logged", len(list))
	}
}

// An expiry date no longer what the batch left refuses the undo.
func TestUndoBatch_RefusedWhenTheExpiryDateMoved(t *testing.T) {
	f := logUndoableBatch(t)
	expectJSON(t, send(t, f.e, http.MethodPut, "/api/tasks/"+itoa(f.expiryTaskID)+"?today="+day(0), map[string]any{
		"equipment_id": f.eqID, "name": "CO2 cartridge", "kind": "expiry", "current_expiry_date": day(60),
	}), http.StatusOK, "set a new expiry date")

	rec := undoPost(t, f.e, "my-space", f.token)
	expectJSON(t, rec, http.StatusConflict, "undo after the expiry date moved")

	var current sql.NullString
	if err := f.h.DB.QueryRow("SELECT current_expiry_date FROM tasks WHERE id = ?", f.expiryTaskID).Scan(&current); err != nil {
		t.Fatalf("read the expiry task: %v", err)
	}
	if !current.Valid || current.String != day(60) {
		t.Errorf("current_expiry_date = %q, want the new %s kept", current.String, day(60))
	}
}

// A job outside the token, created after the batch, on a task or equipment
// whose values the undo would put back refuses the undo (doc/data-model.md,
// "Logging several jobs"): the values the batch left still match, but putting
// the before values back would contradict the later job. A job on an
// unrelated row, or one logged before the batch, does not refuse it.
func TestUndoBatch_RefusedWhenALaterJobExists(t *testing.T) {
	t.Run("a later job on the expiry task whose date the batch cleared", func(t *testing.T) {
		f := logUndoableBatch(t)
		expectJSON(t, send(t, f.e, http.MethodPost, "/api/spaces/my-space/interventions", map[string]any{
			"task_id": f.expiryTaskID, "date": day(0), "expiry_date": day(500),
		}), http.StatusCreated, "log a later job on the expiry task")

		rec := undoPost(t, f.e, "my-space", f.token)
		answer := expectJSON(t, rec, http.StatusConflict, "undo after a later job on the expiry task")
		if answer["error"] != "Something changed since" {
			t.Errorf("error = %q, want %q", answer["error"], "Something changed since")
		}
		if list := listSpaceInterventions(t, f.e); len(list) != 4 {
			t.Errorf("interventions after the refused undo = %d, want the 4 logged", len(list))
		}
		var current sql.NullString
		if err := f.h.DB.QueryRow("SELECT current_expiry_date FROM tasks WHERE id = ?", f.expiryTaskID).Scan(&current); err != nil {
			t.Fatalf("read the expiry task: %v", err)
		}
		if current.Valid {
			t.Errorf("current_expiry_date = %q, want it still cleared, nothing put back", current.String)
		}
	})
	t.Run("a later job with hours_at equal to the batch's reading", func(t *testing.T) {
		f := logUndoableBatch(t)
		expectJSON(t, send(t, f.e, http.MethodPost, "/api/spaces/my-space/interventions", map[string]any{
			"task_id": f.taskID, "date": day(0), "hours_at": 150,
		}), http.StatusCreated, "log a later job at the same reading")

		rec := undoPost(t, f.e, "my-space", f.token)
		expectJSON(t, rec, http.StatusConflict, "undo after a later job at the same reading")
		assertReading(t, (&meterFixture{t: t, e: f.e}).equipment(f.eqID), 150)
		if list := listSpaceInterventions(t, f.e); len(list) != 4 {
			t.Errorf("interventions after the refused undo = %d, want the 4 logged", len(list))
		}
	})
	t.Run("a later job on the task whose set-aside the batch ended", func(t *testing.T) {
		f := logUndoableBatch(t)
		expectJSON(t, send(t, f.e, http.MethodPost, "/api/spaces/my-space/interventions", map[string]any{
			"task_id": f.asideTaskID, "date": day(0),
		}), http.StatusCreated, "log a later job on the set-aside task")

		rec := undoPost(t, f.e, "my-space", f.token)
		expectJSON(t, rec, http.StatusConflict, "undo after a later job on the set-aside task")
		task := expectJSON(t, send(t, f.e, http.MethodGet, "/api/tasks/"+itoa(f.asideTaskID)+"?today="+day(0), nil), http.StatusOK, "read the aside task")
		if sa := setAsideOf(task); sa != nil {
			t.Errorf("set_aside = %v, want none kept, nothing put back", sa)
		}
		if list := listSpaceInterventions(t, f.e); len(list) != 4 {
			t.Errorf("interventions after the refused undo = %d, want the 4 logged", len(list))
		}
	})
	t.Run("a later job on an unrelated task still allows the undo", func(t *testing.T) {
		f := logUndoableBatch(t)
		other := createTaskJSON(t, f.e, map[string]any{"equipment_id": f.plainEqID, "name": "Engine check", "months_interval": 1})
		expectJSON(t, send(t, f.e, http.MethodPost, "/api/spaces/my-space/interventions", map[string]any{
			"task_id": other["id"], "date": day(0),
		}), http.StatusCreated, "log a later job on an unrelated task")

		rec := undoPost(t, f.e, "my-space", f.token)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("undo: expected 204, got %d (%s)", rec.Code, rec.Body.String())
		}
		assertReading(t, (&meterFixture{t: t, e: f.e}).equipment(f.eqID), 100)
		if list := listSpaceInterventions(t, f.e); len(list) != 1 {
			t.Errorf("interventions after the undo = %d, want the unrelated job alone", len(list))
		}
	})
	t.Run("a job logged before the batch on the same equipment still allows the undo", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		useTestClock(h)
		eq := seedHourEquipment(t, h, 100, 72*time.Hour)
		task := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Oil change", "months_interval": 6})
		expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/interventions", map[string]any{
			"task_id": task["id"], "date": day(-1), "hours_at": 120,
		}), http.StatusCreated, "log an older job")
		token := batchToken(t, e, []map[string]any{{"task_id": task["id"], "date": day(0), "hours_at": 150}})

		rec := undoPost(t, e, "my-space", token)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("undo: expected 204, got %d (%s)", rec.Code, rec.Body.String())
		}
		assertReading(t, (&meterFixture{t: t, e: e}).equipment(eq), 120)
		if list := listSpaceInterventions(t, e); len(list) != 1 {
			t.Errorf("interventions after the undo = %d, want the older job alone", len(list))
		}
	})
	t.Run("a job logged before the batch on the same set-aside task still allows the undo", func(t *testing.T) {
		e, _, _, taskID := asideServer(t)
		expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(taskID)+"/set-aside?today="+day(0), map[string]any{
			"reason": "part", "note": "Propeller", "since": day(-2),
		}), http.StatusOK, "set aside")
		// Dated before the set-aside: it fills the history and ends nothing.
		expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/interventions", map[string]any{
			"task_id": taskID, "date": day(-3),
		}), http.StatusCreated, "log an older job")
		token := batchToken(t, e, []map[string]any{{"task_id": taskID, "date": day(0)}})

		rec := undoPost(t, e, "my-space", token)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("undo: expected 204, got %d (%s)", rec.Code, rec.Body.String())
		}
		task := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil), http.StatusOK, "read the aside task")
		if sa := setAsideOf(task); sa == nil || sa["reason"] != "part" {
			t.Errorf("set_aside = %v, want the part set-aside back", sa)
		}
		if list := listSpaceInterventions(t, e); len(list) != 1 {
			t.Errorf("interventions after the undo = %d, want the older job alone", len(list))
		}
	})
}

// An id outside the space named in the path touches nothing. An equipment or
// task id answers 404 with the row's not-found message; an intervention id
// answers 409 "Something changed since", exactly like one deleted since the
// batch, so the answer does not tell whether a foreign id exists
// (doc/spaces.md, "Rows by id").
func TestUndoBatch_OutsideTheSpace(t *testing.T) {
	cases := []struct {
		name       string
		forge      func(token map[string]any, other target)
		wantStatus int
		wantError  string
	}{
		{"an intervention of the other space", func(token map[string]any, other target) {
			token["interventions"].([]any)[0].(map[string]any)["id"] = float64(other.inv)
		}, http.StatusConflict, "Something changed since"},
		{"an equipment of the other space", func(token map[string]any, other target) {
			token["equipments"].([]any)[0].(map[string]any)["id"] = float64(other.eq)
		}, http.StatusNotFound, "Equipment not found"},
		{"a task of the other space", func(token map[string]any, other target) {
			token["tasks"].([]any)[0].(map[string]any)["id"] = float64(other.task)
		}, http.StatusNotFound, "Task not found"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			w := newCrossWorld(t)
			// Alice logs a batch on her own space, raising her reading.
			rec := as(w.e, w.alice, http.MethodPost, "/api/spaces/my-space/interventions/batch", map[string]any{
				"interventions": []map[string]any{{"task_id": w.a.task, "date": pastDate(), "hours_at": 50}},
			})
			answer := decode[map[string]any](t, rec, http.StatusCreated)
			token, ok := answer["undo"].(map[string]any)
			if !ok {
				t.Fatalf("the batch answer carries no undo token: %v", answer)
			}
			tc.forge(token, w.b)

			rec = as(w.e, w.alice, http.MethodPost, "/api/spaces/my-space/interventions/undo", token)
			if rec.Code != tc.wantStatus {
				t.Fatalf("undo naming %s: got %d (%s), want %d", tc.name, rec.Code, rec.Body.String(), tc.wantStatus)
			}
			if got := errorOf(t, rec); got != tc.wantError {
				t.Errorf("error = %q, want %q", got, tc.wantError)
			}
			// Nothing moved: alice's job is still there (the one seedSpaceRows
			// made and the one the batch logged), bob's rows untouched.
			if list := decode[[]map[string]any](t, as(w.e, w.alice, http.MethodGet, "/api/spaces/my-space/interventions", nil), http.StatusOK); len(list) != 2 {
				t.Errorf("alice's interventions = %d, want her 2 kept", len(list))
			}
			if rec := as(w.e, w.bob, http.MethodGet, "/api/interventions/"+itoa(w.b.inv), nil); rec.Code != http.StatusOK {
				t.Errorf("bob's intervention answers %d, want it untouched", rec.Code)
			}
		})
	}
}

// A token that names nothing changes nothing and answers 204.
func TestUndoBatch_EmptyTokenChangesNothing(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	eq := seedHourEquipment(t, h, 100, 72*time.Hour)
	before := (&meterFixture{t: t, e: e}).equipment(eq)

	rec := undoPost(t, e, "my-space", json.RawMessage(`{"interventions": [], "equipments": [], "tasks": []}`))
	if rec.Code != http.StatusNoContent {
		t.Fatalf("empty undo: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	after := (&meterFixture{t: t, e: e}).equipment(eq)
	assertReading(t, after, 100)
	assertFreshnessUnchanged(t, before, after)
}

// Two jobs of a batch on the same task or equipment are undone together, and
// the before the token holds is the state before the first of them
// (doc/data-model.md, "Logging several jobs").
func TestUndoBatch_TwoJobsOnTheSameRow(t *testing.T) {
	t.Run("the same equipment", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		useTestClock(h)
		eq := seedHourEquipment(t, h, 100, 72*time.Hour)
		task := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Oil change", "months_interval": 6})
		token := batchToken(t, e, []map[string]any{
			{"task_id": task["id"], "date": day(0), "hours_at": 120},
			{"task_id": task["id"], "date": day(0), "hours_at": 150},
		})
		undo := decodeUndo(t, token)
		before, after := undoEntry(t, "equipment", undo.Equipments, eq)
		if before["hours"] != 100.0 || after["hours"] != 150.0 {
			t.Errorf("reading before/after = %v/%v, want 100/150 (the state before the first job)", before["hours"], after["hours"])
		}
		assertReading(t, (&meterFixture{t: t, e: e}).equipment(eq), 150)

		rec := undoPost(t, e, "my-space", token)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("undo: expected 204, got %d (%s)", rec.Code, rec.Body.String())
		}
		assertReading(t, (&meterFixture{t: t, e: e}).equipment(eq), 100)
		if list := listSpaceInterventions(t, e); len(list) != 0 {
			t.Errorf("interventions after the undo = %d, want 0", len(list))
		}
	})
	t.Run("the same expiry task", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		useTestClock(h)
		eq := seedEquipment(t, h)
		task := createTaskJSON(t, e, map[string]any{
			"equipment_id": eq, "name": "CO2 cartridge", "kind": "expiry", "current_expiry_date": day(30),
		})
		taskID := int(task["id"].(float64))
		token := batchToken(t, e, []map[string]any{
			{"task_id": taskID, "date": day(0), "expiry_date": day(400)},
			{"task_id": taskID, "date": day(0), "expiry_date": day(500)},
		})
		undo := decodeUndo(t, token)
		before, after := undoEntry(t, "task", undo.Tasks, taskID)
		if before["current_expiry_date"] != day(30) || after["current_expiry_date"] != nil {
			t.Errorf("expiry date before/after = %v/%v, want %s/none (the state before the first job)",
				before["current_expiry_date"], after["current_expiry_date"], day(30))
		}

		rec := undoPost(t, e, "my-space", token)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("undo: expected 204, got %d (%s)", rec.Code, rec.Body.String())
		}
		var current sql.NullString
		if err := h.DB.QueryRow("SELECT current_expiry_date FROM tasks WHERE id = ?", taskID).Scan(&current); err != nil {
			t.Fatalf("read the task: %v", err)
		}
		if !current.Valid || current.String != day(30) {
			t.Errorf("current_expiry_date = %q, want %s back", current.String, day(30))
		}
		if list := listSpaceInterventions(t, e); len(list) != 0 {
			t.Errorf("interventions after the undo = %d, want 0", len(list))
		}
	})
}

// The undo of a batch that raised an equipment's reading from none clears it:
// an explicit null reading in the token is accepted and puts the absence back
// (doc/data-model.md, "Logging several jobs").
func TestUndoBatch_EquipmentWithoutAReading(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	f := &meterFixture{t: t, e: e}
	eq := seedHourEquipmentWithoutReading(t, f)
	task := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Oil change", "months_interval": 6})
	token := batchToken(t, e, []map[string]any{{"task_id": task["id"], "date": day(0), "hours_at": 150}})
	assertReading(t, f.equipment(eq), 150)

	rec := undoPost(t, e, "my-space", token)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("undo: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	after := f.equipment(eq)
	if after.Hours != nil || after.HoursUpdatedAt != nil {
		t.Errorf("reading after the undo = %v at %v, want none back", after.Hours, after.HoursUpdatedAt)
	}
	if list := listSpaceInterventions(t, e); len(list) != 0 {
		t.Errorf("interventions after the undo = %d, want 0", len(list))
	}
}

// The undo puts back a set-aside with its until, as the set-aside route stored
// it (doc/data-model.md, "Logging several jobs").
func TestUndoBatch_SetAsideWithUntil(t *testing.T) {
	e, h, _, taskID := asideServer(t)
	expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(taskID)+"/set-aside?today="+day(0), map[string]any{
		"reason": "moment", "note": "Winter layup", "since": day(-2), "until": day(30),
	}), http.StatusOK, "set aside with an until")
	token := batchToken(t, e, []map[string]any{{"task_id": taskID, "date": day(0)}})

	rec := undoPost(t, e, "my-space", token)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("undo: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	reason, note, until, since := asideColumns(t, h, taskID)
	if !reason.Valid || reason.String != "moment" || !note.Valid || note.String != "Winter layup" ||
		!until.Valid || until.String != day(30) || !since.Valid || since.String != day(-2) {
		t.Errorf("columns = %q %q %q %q, want the moment set-aside with its until back",
			reason.String, note.String, until.String, since.String)
	}
	if list := listSpaceInterventions(t, e); len(list) != 0 {
		t.Errorf("interventions after the undo = %d, want 0", len(list))
	}
}

// An exceptional job — no task, its own label — is logged in a batch like any
// job, and its undo deletes it and puts back what it changed on its equipment.
func TestUndoBatch_ExceptionalJob(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	eq := seedHourEquipment(t, h, 100, 72*time.Hour)
	token := batchToken(t, e, []map[string]any{
		{"equipment_id": eq, "exceptional_label": "Engine replacement", "date": day(0), "hours_at": 150},
	})
	assertReading(t, (&meterFixture{t: t, e: e}).equipment(eq), 150)

	rec := undoPost(t, e, "my-space", token)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("undo: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	assertReading(t, (&meterFixture{t: t, e: e}).equipment(eq), 100)
	if list := listSpaceInterventions(t, e); len(list) != 0 {
		t.Errorf("interventions after the undo = %d, want 0", len(list))
	}
}

// A body that is not JSON is refused with 400 and changes nothing.
func TestUndoBatch_MalformedJSON(t *testing.T) {
	f := logUndoableBatch(t)
	rec := sendRaw(t, f.e, http.MethodPost, "/api/spaces/my-space/interventions/undo", `{"interventions": [`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("malformed JSON: expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}
	if list := listSpaceInterventions(t, f.e); len(list) != 3 {
		t.Errorf("interventions after the refused undo = %d, want the 3 logged", len(list))
	}
	assertReading(t, (&meterFixture{t: t, e: f.e}).equipment(f.eqID), 150)
}

// The values an undo writes back are checked like the routes that may set
// them: a forged token cannot store what no route would accept.
func TestUndoBatch_RefusesForgedBeforeValues(t *testing.T) {
	cases := []struct {
		name  string
		forge func(token map[string]any, f *undoFixture)
		want  string
	}{
		{"a negative reading", func(token map[string]any, f *undoFixture) {
			eq := token["equipments"].([]any)[0].(map[string]any)
			eq["before"].(map[string]any)["hours"] = -1
		}, "Hours cannot be negative"},
		{"an unknown set-aside reason", func(token map[string]any, f *undoFixture) {
			for _, e := range token["tasks"].([]any) {
				entry := e.(map[string]any)
				if entry["id"] == float64(f.asideTaskID) {
					entry["before"].(map[string]any)["set_aside"].(map[string]any)["reason"] = "bogus"
				}
			}
		}, "reason must be professional, part, moment or other"},
		{"a set-aside since that is not a date", func(token map[string]any, f *undoFixture) {
			for _, e := range token["tasks"].([]any) {
				entry := e.(map[string]any)
				if entry["id"] == float64(f.asideTaskID) {
					entry["before"].(map[string]any)["set_aside"].(map[string]any)["since"] = "soon"
				}
			}
		}, "since must be a YYYY-MM-DD date"},
		{"an expiry date that is not a date", func(token map[string]any, f *undoFixture) {
			for _, e := range token["tasks"].([]any) {
				entry := e.(map[string]any)
				if entry["id"] == float64(f.expiryTaskID) {
					entry["before"].(map[string]any)["current_expiry_date"] = "soon"
				}
			}
		}, "current_expiry_date must be a YYYY-MM-DD date"},
		{"a current expiry date on an interval task", func(token map[string]any, f *undoFixture) {
			for _, e := range token["tasks"].([]any) {
				entry := e.(map[string]any)
				if entry["id"] == float64(f.taskID) {
					entry["before"].(map[string]any)["current_expiry_date"] = day(30)
				}
			}
		}, "current_expiry_date is only for expiry tasks"},
		{"a reading without its freshness", func(token map[string]any, f *undoFixture) {
			eq := token["equipments"].([]any)[0].(map[string]any)
			eq["before"].(map[string]any)["hours_updated_at"] = nil
		}, "hours_updated_at is required with a reading"},
		{"a freshness without a reading", func(token map[string]any, f *undoFixture) {
			// No route sets a freshness beside a null reading: every one
			// writes the two together, so a forged token must not either.
			eq := token["equipments"].([]any)[0].(map[string]any)
			eq["before"].(map[string]any)["hours"] = nil
		}, "hours_updated_at requires a reading"},
		{"a freshness in the future", func(token map[string]any, f *undoFixture) {
			eq := token["equipments"].([]any)[0].(map[string]any)
			eq["before"].(map[string]any)["hours_updated_at"] = testClock.Add(48 * time.Hour).Format(time.RFC3339Nano)
		}, "hours_updated_at cannot be in the future"},
		{"a set-aside since in the future", func(token map[string]any, f *undoFixture) {
			for _, e := range token["tasks"].([]any) {
				entry := e.(map[string]any)
				if entry["id"] == float64(f.asideTaskID) {
					entry["before"].(map[string]any)["set_aside"].(map[string]any)["since"] = day(2)
				}
			}
		}, "since cannot be after today"},
		{"an equipment entry without a before", func(token map[string]any, f *undoFixture) {
			delete(token["equipments"].([]any)[0].(map[string]any), "before")
		}, "before is required"},
		{"a task entry without a before", func(token map[string]any, f *undoFixture) {
			delete(token["tasks"].([]any)[0].(map[string]any), "before")
		}, "before is required"},
		{"a reading on an equipment that does not track hours", func(token map[string]any, f *undoFixture) {
			// The plain equipment's before takes a reading with the freshness
			// the hour-tracked equipment's before holds, so only the tracking
			// rule refuses it.
			var freshness any
			for _, e := range token["equipments"].([]any) {
				entry := e.(map[string]any)
				if entry["id"] == float64(f.eqID) {
					freshness = entry["before"].(map[string]any)["hours_updated_at"]
				}
			}
			for _, e := range token["equipments"].([]any) {
				entry := e.(map[string]any)
				if entry["id"] == float64(f.plainEqID) {
					before := entry["before"].(map[string]any)
					before["hours"] = 50
					before["hours_updated_at"] = freshness
				}
			}
		}, "equipment does not track hours"},
		{"a note over 100 characters", func(token map[string]any, f *undoFixture) {
			for _, e := range token["tasks"].([]any) {
				entry := e.(map[string]any)
				if entry["id"] == float64(f.asideTaskID) {
					entry["before"].(map[string]any)["set_aside"].(map[string]any)["note"] = strings.Repeat("x", 101)
				}
			}
		}, "note is longer than 100 characters"},
		{"an other set-aside without a note", func(token map[string]any, f *undoFixture) {
			for _, e := range token["tasks"].([]any) {
				entry := e.(map[string]any)
				if entry["id"] == float64(f.asideTaskID) {
					sa := entry["before"].(map[string]any)["set_aside"].(map[string]any)
					sa["reason"] = "other"
					sa["note"] = ""
				}
			}
		}, "Say what the task needs"},
		{"an until that is not a date", func(token map[string]any, f *undoFixture) {
			for _, e := range token["tasks"].([]any) {
				entry := e.(map[string]any)
				if entry["id"] == float64(f.asideTaskID) {
					entry["before"].(map[string]any)["set_aside"].(map[string]any)["until"] = "soon"
				}
			}
		}, "until must be a YYYY-MM-DD date"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := logUndoableBatch(t)
			var token map[string]any
			if err := json.Unmarshal(f.token, &token); err != nil {
				t.Fatalf("decode the token: %v", err)
			}
			tc.forge(token, f)

			rec := undoPost(t, f.e, "my-space", mustJSON(t, token))
			answer := expectJSON(t, rec, http.StatusBadRequest, "undo with a forged value")
			if answer["error"] != tc.want {
				t.Errorf("error = %q, want %q", answer["error"], tc.want)
			}
			if list := listSpaceInterventions(t, f.e); len(list) != 3 {
				t.Errorf("interventions after the refused undo = %d, want the 3 logged", len(list))
			}
		})
	}
}

// mustJSON encodes v for a request body.
func mustJSON(t *testing.T, v any) json.RawMessage {
	t.Helper()
	raw, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("encode: %v", err)
	}
	return raw
}
