package tests

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
)

// Issue #316 (slice 1): POST /api/spaces/{slug}/interventions/batch logs a
// day's work in one request, all or nothing (doc/data-model.md, "Logging
// several jobs"). Each job is checked by the rules of the single route, in
// the list's order; a refused one stores nothing and answers 400 with the
// reason and the job's place in the list, from 0.

// batchPost sends a batch log request.
func batchPost(t *testing.T, e *echo.Echo, jobs []map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	return send(t, e, http.MethodPost, "/api/spaces/my-space/interventions/batch",
		map[string]any{"interventions": jobs})
}

// sendRaw makes a request with a raw body, for the malformed-JSON cases.
func sendRaw(t *testing.T, e *echo.Echo, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

// A body that is not JSON is refused with 400 and stores nothing.
func TestBatchLog_MalformedJSON(t *testing.T) {
	e, _, _ := newTestServer(t)
	rec := sendRaw(t, e, http.MethodPost, "/api/spaces/my-space/interventions/batch", `{"interventions": [`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("malformed JSON: expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}
	if list := listSpaceInterventions(t, e); len(list) != 0 {
		t.Errorf("interventions after the refused batch = %d, want 0", len(list))
	}
}

// batchRefusal decodes the answer of a refused batch: the reason and the
// index of the refused job.
func batchRefusal(t *testing.T, rec *httptest.ResponseRecorder) (string, int) {
	t.Helper()
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}
	var b struct {
		Error string `json:"error"`
		Index *int   `json:"index"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &b); err != nil {
		t.Fatalf("decode refusal: %v (%s)", err, rec.Body.String())
	}
	if b.Index == nil {
		t.Fatalf("refusal has no index: %s", rec.Body.String())
	}
	return b.Error, *b.Index
}

// listSpaceInterventions reads the interventions of the open instance's space.
func listSpaceInterventions(t *testing.T, e *echo.Echo) []map[string]any {
	t.Helper()
	return decode[[]map[string]any](t, send(t, e, http.MethodGet, "/api/spaces/my-space/interventions", nil), http.StatusOK)
}

// A job refused in the middle of the batch stores nothing, not even the jobs
// before it, and the answer names its place in the list.
func TestBatchLog_RefusedJobInTheMiddle_StoresNothing(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	eq := seedEquipment(t, h)
	taskA := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Oil change", "months_interval": 6})
	taskB := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Filter change", "months_interval": 6})

	rec := batchPost(t, e, []map[string]any{
		{"task_id": taskA["id"], "date": day(0)},
		{"task_id": 9999, "date": day(0)},
		{"task_id": taskB["id"], "date": day(0)},
	})

	reason, index := batchRefusal(t, rec)
	if reason != "task not found" {
		t.Errorf("error = %q, want %q", reason, "task not found")
	}
	if index != 1 {
		t.Errorf("index = %d, want 1 (the refused job's place in the list)", index)
	}
	if list := listSpaceInterventions(t, e); len(list) != 0 {
		t.Errorf("interventions after the refused batch = %d, want 0 (all or nothing)", len(list))
	}
}

// A batch of valid jobs is stored in one transaction and answered in the
// request's order, with each job's effects applied: the first job raises the
// reading, the second, lower one does not lower it, as two requests would.
func TestBatchLog_StoresTheJobsInOrder(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	eq := seedHourEquipment(t, h, 100, 72*time.Hour)
	taskA := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Oil change", "months_interval": 6})
	taskB := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Filter change", "months_interval": 6})

	rec := batchPost(t, e, []map[string]any{
		{"task_id": taskA["id"], "date": day(0), "hours_at": 150, "comments": "first"},
		{"task_id": taskB["id"], "date": day(0), "hours_at": 120, "comments": "second"},
	})
	answer := expectJSON(t, rec, http.StatusCreated, "batch log")
	jobs, ok := answer["interventions"].([]any)
	if !ok || len(jobs) != 2 {
		t.Fatalf("interventions = %v, want the 2 jobs logged", answer["interventions"])
	}
	first, second := jobs[0].(map[string]any), jobs[1].(map[string]any)
	if first["task_id"] != taskA["id"] || second["task_id"] != taskB["id"] {
		t.Errorf("answer order = task %v then %v, want the request's order", first["task_id"], second["task_id"])
	}
	if first["comments"] != "first" || second["comments"] != "second" {
		t.Errorf("comments = %v, %v, want each job's own", first["comments"], second["comments"])
	}
	for _, j := range []map[string]any{first, second} {
		if j["id"] == nil {
			t.Errorf("job %v has no id", j)
		}
		if j["photo_count"] != 0.0 {
			t.Errorf("photo_count = %v, want 0 on a new job", j["photo_count"])
		}
	}

	if list := listSpaceInterventions(t, e); len(list) != 2 {
		t.Errorf("stored interventions = %d, want 2", len(list))
	}
	f := &meterFixture{t: t, e: e}
	after := f.equipment(eq)
	assertReading(t, after, 150)
	assertFresh(t, after)
}

// Two jobs for the same task in one batch are accepted, as two requests would be.
func TestBatchLog_TwoJobsForTheSameTask(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	eq := seedEquipment(t, h)
	task := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Oil change", "months_interval": 6})

	rec := batchPost(t, e, []map[string]any{
		{"task_id": task["id"], "date": day(0), "comments": "morning"},
		{"task_id": task["id"], "date": day(0), "comments": "evening"},
	})
	expectJSON(t, rec, http.StatusCreated, "batch log")

	list := listSpaceInterventions(t, e)
	if len(list) != 2 {
		t.Fatalf("stored interventions = %d, want 2", len(list))
	}
	for _, inv := range list {
		if inv["task_id"] != task["id"] {
			t.Errorf("intervention on task %v, want %v", inv["task_id"], task["id"])
		}
	}
}

// An hour-meter replacement is refused in a batch: it is logged on its own,
// through the single route. The jobs before it are rolled back with it.
func TestBatchLog_HourMeterReplacementRefused(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	eq := seedHourEquipment(t, h, 100, 72*time.Hour)
	task := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Oil change", "months_interval": 6})

	rec := batchPost(t, e, []map[string]any{
		{"task_id": task["id"], "date": day(0)},
		{"equipment_id": eq, "exceptional_label": "Hour-meter replaced", "date": day(0), "hours_at": 100, "meter_start": 0},
	})

	reason, index := batchRefusal(t, rec)
	if reason != "Log an hour-meter replacement on its own" {
		t.Errorf("error = %q, want %q", reason, "Log an hour-meter replacement on its own")
	}
	if index != 1 {
		t.Errorf("index = %d, want 1", index)
	}
	if list := listSpaceInterventions(t, e); len(list) != 0 {
		t.Errorf("interventions after the refused batch = %d, want 0", len(list))
	}
	assertReading(t, (&meterFixture{t: t, e: e}).equipment(eq), 100)
}

// The list itself is refused when it is not 1 to 50 jobs; 50 jobs are accepted.
func TestBatchLog_ListSizeRefused(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	eq := seedEquipment(t, h)
	task := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Oil change", "months_interval": 6})
	job := func() map[string]any { return map[string]any{"task_id": task["id"], "date": day(0)} }

	jobs := func(n int) []map[string]any {
		out := make([]map[string]any, n)
		for i := range out {
			out[i] = job()
		}
		return out
	}
	cases := []struct {
		name string
		body map[string]any
	}{
		{"no interventions key", map[string]any{}},
		{"empty list", map[string]any{"interventions": []map[string]any{}}},
		{"51 jobs", map[string]any{"interventions": jobs(51)}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := send(t, e, http.MethodPost, "/api/spaces/my-space/interventions/batch", tc.body)
			got := expectJSON(t, rec, http.StatusBadRequest, tc.name)
			if got["error"] != "interventions must list 1 to 50 jobs" {
				t.Errorf("error = %q, want %q", got["error"], "interventions must list 1 to 50 jobs")
			}
			if _, ok := got["index"]; ok {
				t.Errorf("index = %v, want none: no job is refused, the list is", got["index"])
			}
		})
	}
	if list := listSpaceInterventions(t, e); len(list) != 0 {
		t.Errorf("interventions after the refused lists = %d, want 0", len(list))
	}

	expectJSON(t, batchPost(t, e, jobs(50)), http.StatusCreated, "50 jobs")
	if list := listSpaceInterventions(t, e); len(list) != 50 {
		t.Errorf("stored interventions = %d, want 50", len(list))
	}
}

// Each job is checked by the rules of the single route, with the same
// reasons: the batch only adds the job's index to the answer.
func TestBatchLog_SharesTheSingleRoutesRules(t *testing.T) {
	cases := []struct {
		name string
		job  func(eq, task, expiryTask any) map[string]any
		want string
	}{
		{"a negative reading", func(eq, task, expiryTask any) map[string]any {
			return map[string]any{"task_id": task, "date": day(0), "hours_at": -1}
		}, "Hours cannot be negative"},
		{"a date in the future", func(eq, task, expiryTask any) map[string]any {
			return map[string]any{"task_id": task, "date": day(2)}
		}, "intervention date cannot be in the future"},
		{"a malformed date", func(eq, task, expiryTask any) map[string]any {
			return map[string]any{"task_id": task, "date": "soon"}
		}, "date must be a YYYY-MM-DD date"},
		{"a task and a label", func(eq, task, expiryTask any) map[string]any {
			return map[string]any{"task_id": task, "exceptional_label": "x", "date": day(0)}
		}, "exceptional_label is only for exceptional interventions"},
		{"an exceptional job without equipment", func(eq, task, expiryTask any) map[string]any {
			return map[string]any{"exceptional_label": "x", "date": day(0)}
		}, "equipment_id is required for exceptional interventions"},
		{"an exceptional job without label", func(eq, task, expiryTask any) map[string]any {
			return map[string]any{"equipment_id": eq, "date": day(0)}
		}, "exceptional_label is required for exceptional interventions"},
		{"an unknown equipment", func(eq, task, expiryTask any) map[string]any {
			return map[string]any{"equipment_id": 9999, "exceptional_label": "x", "date": day(0)}
		}, "equipment not found"},
		{"an expiry task without expiry date", func(eq, task, expiryTask any) map[string]any {
			return map[string]any{"task_id": expiryTask, "date": day(0)}
		}, "expiry_date is required for an intervention on an expiry task"},
		{"an expiry date on an interval task", func(eq, task, expiryTask any) map[string]any {
			return map[string]any{"task_id": task, "date": day(0), "expiry_date": day(10)}
		}, "expiry_date is only for interventions on expiry tasks"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			e, h, _ := newTestServer(t)
			useTestClock(h)
			eq := seedEquipment(t, h)
			task := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Oil change", "months_interval": 6})
			expiryTask := createTaskJSON(t, e, map[string]any{
				"equipment_id": eq, "name": "CO2 cartridge", "kind": "expiry", "current_expiry_date": day(30),
			})

			rec := batchPost(t, e, []map[string]any{
				{"task_id": task["id"], "date": day(0)},
				tc.job(eq, task["id"], expiryTask["id"]),
			})
			reason, index := batchRefusal(t, rec)
			if reason != tc.want {
				t.Errorf("error = %q, want %q", reason, tc.want)
			}
			if index != 1 {
				t.Errorf("index = %d, want 1", index)
			}
			if list := listSpaceInterventions(t, e); len(list) != 0 {
				t.Errorf("interventions after the refused batch = %d, want 0", len(list))
			}
		})
	}
}

// A reading outside its counter period is refused like on the single route,
// from inside the transaction: the jobs stored before it are rolled back.
func TestBatchLog_ReadingOutsideCounterPeriod_StoresNothing(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	eq := seedHourEquipment(t, h, 1491, 72*time.Hour)
	// The counter was replaced 30 days ago at 1434 h, the new one from 0 h.
	expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/interventions", map[string]any{
		"equipment_id": eq, "exceptional_label": "Hour-meter replaced",
		"date": day(-30), "hours_at": 1434, "meter_start": 0,
	}), http.StatusCreated, "log the replacement")
	task := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Oil change", "months_interval": 6})

	rec := batchPost(t, e, []map[string]any{
		{"task_id": task["id"], "date": day(0), "hours_at": 1500},
		// Dated before the replacement, above the old counter's last reading.
		{"task_id": task["id"], "date": day(-60), "hours_at": 1500},
	})

	reason, index := batchRefusal(t, rec)
	want := "Hours cannot be above 1434 h, the old counter's last reading at the hour-meter replacement of " + day(-30)
	if reason != want {
		t.Errorf("error = %q, want %q", reason, want)
	}
	if index != 1 {
		t.Errorf("index = %d, want 1", index)
	}
	// Only the replacement logged on the single route is left; the reading
	// the first job raised is rolled back with it.
	if list := listSpaceInterventions(t, e); len(list) != 1 {
		t.Errorf("interventions after the refused batch = %d, want the replacement alone", len(list))
	}
	assertReading(t, (&meterFixture{t: t, e: e}).equipment(eq), 1491)
}

// A job dated on or after the day its task was set aside ends the set-aside,
// like on the single route.
func TestBatchLog_EndsSetAside(t *testing.T) {
	e, h, _, taskID := asideServer(t)
	expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(taskID)+"/set-aside?today="+day(0), map[string]any{
		"reason": "part", "note": "Propeller", "since": day(-2),
	}), http.StatusOK, "set aside")

	expectJSON(t, batchPost(t, e, []map[string]any{
		{"task_id": taskID, "date": day(0)},
	}), http.StatusCreated, "batch log")

	task := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil), http.StatusOK, "read")
	if sa := setAsideOf(task); sa != nil {
		t.Errorf("set_aside = %v, want none once the work is logged", sa)
	}
	reason, note, until, since := asideColumns(t, h, taskID)
	if reason.Valid || note.Valid || until.Valid || since.Valid {
		t.Errorf("columns = %q %q %q %q, want all NULL once the work is logged", reason.String, note.String, until.String, since.String)
	}
}

// A job on an expiry task clears the task's current expiry date, like on the
// single route: it belonged to the part just replaced.
func TestBatchLog_ClearsReplacedExpiryDate(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	eq := seedEquipment(t, h)
	task := createTaskJSON(t, e, map[string]any{
		"equipment_id": eq, "name": "CO2 cartridge", "kind": "expiry", "current_expiry_date": day(5),
	})
	taskID := int(task["id"].(float64))

	expectJSON(t, batchPost(t, e, []map[string]any{
		{"task_id": taskID, "date": day(0), "expiry_date": day(400)},
	}), http.StatusCreated, "batch log")

	var current sql.NullString
	if err := h.DB.QueryRow("SELECT current_expiry_date FROM tasks WHERE id = ?", taskID).Scan(&current); err != nil {
		t.Fatalf("read the task: %v", err)
	}
	if current.Valid {
		t.Errorf("current_expiry_date = %q, want cleared once the part is replaced", current.String)
	}
	if list := listSpaceInterventions(t, e); len(list) != 1 || list[0]["expiry_date"] != day(400) {
		t.Errorf("interventions = %v, want the one logged with its expiry date", list)
	}
}

// Issue #316 review: the batch log and its undo take the write lock at the
// start of their transaction. Under a concurrent writer they wait for it,
// where a transaction that reads before it writes fails at once with "database
// is locked": SQLite refuses a lock upgrade after reads, to avoid a deadlock,
// and the driver's busy timeout only applies to a lock taken first.
func TestBatchLogAndUndo_WaitForAConcurrentWriter(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	eq := seedEquipment(t, h)
	task := createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Oil change", "months_interval": 6})

	// holdWriteLock takes the database's write lock on a second connection,
	// as a concurrent writer holds it, and returns what releases it.
	holdWriteLock := func() func() {
		conn, err := h.DB.Conn(context.Background())
		if err != nil {
			t.Fatalf("grab a connection: %v", err)
		}
		tx, err := conn.BeginTx(context.Background(), nil)
		if err != nil {
			t.Fatalf("begin the holding transaction: %v", err)
		}
		if _, err := tx.Exec(`UPDATE meta SET value = value WHERE key = 'schema_version'`); err != nil {
			t.Fatalf("take the write lock: %v", err)
		}
		return func() {
			if err := tx.Commit(); err != nil {
				t.Errorf("release the write lock: %v", err)
			}
			conn.Close()
		}
	}

	// ask runs one request in the background and returns its answer channel.
	ask := func(method, path string, body []byte) chan *httptest.ResponseRecorder {
		done := make(chan *httptest.ResponseRecorder, 1)
		go func() {
			req := httptest.NewRequest(method, path, bytes.NewReader(body))
			req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
			rec := httptest.NewRecorder()
			e.ServeHTTP(rec, req)
			done <- rec
		}()
		return done
	}

	// wantWaits checks the request does not answer while the lock is held —
	// a writer that waits cannot finish before the release — then releases
	// the lock and returns the answer.
	wantWaits := func(t *testing.T, done chan *httptest.ResponseRecorder, release func(), what string) *httptest.ResponseRecorder {
		t.Helper()
		select {
		case rec := <-done:
			release()
			t.Fatalf("%s answered while the write lock was held: %d (%s), want it to wait for the lock", what, rec.Code, rec.Body.String())
		case <-time.After(500 * time.Millisecond):
		}
		release()
		select {
		case rec := <-done:
			return rec
		case <-time.After(10 * time.Second):
			t.Fatalf("%s did not answer after the write lock was released", what)
			return nil
		}
	}

	t.Run("the batch log waits", func(t *testing.T) {
		release := holdWriteLock()
		body := mustJSON(t, map[string]any{"interventions": []map[string]any{{"task_id": task["id"], "date": day(0)}}})
		done := ask(http.MethodPost, "/api/spaces/my-space/interventions/batch", body)
		rec := wantWaits(t, done, release, "the batch log")
		if rec.Code != http.StatusCreated {
			t.Fatalf("batch after the lock was released: %d (%s), want 201", rec.Code, rec.Body.String())
		}
		if list := listSpaceInterventions(t, e); len(list) != 1 {
			t.Errorf("interventions after the batch = %d, want 1", len(list))
		}
	})

	t.Run("the undo waits", func(t *testing.T) {
		token := batchToken(t, e, []map[string]any{{"task_id": task["id"], "date": day(0)}})
		release := holdWriteLock()
		done := ask(http.MethodPost, "/api/spaces/my-space/interventions/undo", token)
		rec := wantWaits(t, done, release, "the undo")
		if rec.Code != http.StatusNoContent {
			t.Fatalf("undo after the lock was released: %d (%s), want 204", rec.Code, rec.Body.String())
		}
		if list := listSpaceInterventions(t, e); len(list) != 1 {
			t.Errorf("interventions after the undo = %d, want the first batch's job alone", len(list))
		}
	})
}
