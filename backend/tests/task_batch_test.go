package tests

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/labstack/echo/v4"
)

// Issue #373: POST /api/spaces/{slug}/tasks/batch creates a maintenance
// program in one request, all or nothing (doc/data-model.md, "Several tasks at
// once"). A refusal lists every task at fault, with its place and reason.

const taskBatchPath = "/api/spaces/my-space/tasks/batch"

type taskRefusals struct {
	Error    string `json:"error"`
	Refusals []struct {
		Index int    `json:"index"`
		Error string `json:"error"`
	} `json:"refusals"`
}

func taskBatch(t *testing.T, e *echo.Echo, tasks []any, extra ...map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	body := map[string]any{"tasks": tasks}
	for _, m := range extra {
		for k, v := range m {
			body[k] = v
		}
	}
	return send(t, e, http.MethodPost, taskBatchPath, body)
}

func spaceTaskNames(t *testing.T, e *echo.Echo) []string {
	t.Helper()
	names := []string{}
	for _, task := range decode[[]map[string]any](t, send(t, e, http.MethodGet, "/api/spaces/my-space/tasks", nil), http.StatusOK) {
		names = append(names, task["name"].(string))
	}
	slices.Sort(names)
	return names
}

func TestTaskBatch_CreatesEveryTask_InOrder(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	eq := seedEquipment(t, h)

	got := decode[struct {
		Tasks []map[string]any `json:"tasks"`
	}](t, taskBatch(t, e, []any{
		map[string]any{"equipment_id": eq, "name": " Oil ", "description": "Manual p. 12", "months_interval": 12},
		map[string]any{"equipment_id": eq, "name": "Cartridge", "kind": "expiry", "current_expiry_date": day(10)},
	}), http.StatusCreated)

	if len(got.Tasks) != 2 || got.Tasks[0]["name"] != "Oil" || got.Tasks[1]["name"] != "Cartridge" {
		t.Fatalf("tasks = %v", got.Tasks)
	}
	if got.Tasks[0]["id"] == got.Tasks[1]["id"] || got.Tasks[0]["kind"] != "interval" || got.Tasks[0]["description"] != "Manual p. 12" {
		t.Errorf("tasks = %v", got.Tasks)
	}
	// The computed fields are the list's.
	if got.Tasks[0]["due_status"] != "incomplete" || got.Tasks[1]["due_status"] != "due_soon" || got.Tasks[1]["due_in_days"] != 10.0 {
		t.Errorf("computed fields: %v", got.Tasks)
	}
	if names := spaceTaskNames(t, e); !slices.Equal(names, []string{"Cartridge", "Oil"}) {
		t.Errorf("stored: %v", names)
	}
	// The user's own today counts.
	later := decode[struct {
		Tasks []map[string]any `json:"tasks"`
	}](t, send(t, e, http.MethodPost, taskBatchPath+"?today="+day(1), map[string]any{"tasks": []any{
		map[string]any{"equipment_id": eq, "name": "Flare", "kind": "expiry", "current_expiry_date": day(10)},
	}}), http.StatusCreated)
	if later.Tasks[0]["due_in_days"] != 9.0 {
		t.Errorf("due_in_days of tomorrow = %v", later.Tasks[0]["due_in_days"])
	}
}

// Every task at fault is listed, and not one task is stored.
func TestTaskBatch_ListsEveryTaskAtFault_AndStoresNothing(t *testing.T) {
	e, h, _ := newTestServer(t)
	eq := seedEquipment(t, h)

	got := decode[taskRefusals](t, taskBatch(t, e, []any{
		map[string]any{"equipment_id": eq, "name": "Good", "months_interval": 12},
		map[string]any{"equipment_id": eq, "name": "  ", "months_interval": 12},
		map[string]any{"equipment_id": eq, "name": "No interval"},
		map[string]any{"equipment_id": eq, "name": "Hours", "hours_interval": 100},
		map[string]any{"equipment_id": 9999, "name": "Elsewhere", "months_interval": 1},
		map[string]any{"name": "No equipment", "months_interval": 1},
		map[string]any{"equipment_id": eq, "name": "Weekly", "months_interval": 0.25},
		map[string]any{"equipment_id": eq, "name": "Kind", "kind": "weekly"},
		"not a task",
		map[string]any{"equipment_id": eq, "name": "Good too", "months_interval": 6},
	}), http.StatusBadRequest)

	want := map[int]string{
		1: "Name is required",
		2: "at least one of hours_interval or months_interval must be set",
		3: "hours_interval requires the equipment to have hour-meter tracking enabled",
		4: "equipment not found",
		5: "equipment_id is required and must be a positive integer",
		6: "months_interval cannot be number 0.25",
		7: "kind must be interval or expiry",
		8: "a task cannot be string",
	}
	if got.Error != "Some tasks are refused: nothing is created" || len(got.Refusals) != len(want) {
		t.Fatalf("refusal = %+v", got)
	}
	for i, r := range got.Refusals {
		if r.Error != want[r.Index] {
			t.Errorf("task %d: %q, want %q", r.Index, r.Error, want[r.Index])
		}
		if i > 0 && r.Index <= got.Refusals[i-1].Index {
			t.Errorf("not in the list's order: %+v", got.Refusals)
		}
	}
	if names := spaceTaskNames(t, e); len(names) != 0 {
		t.Errorf("stored: %v", names)
	}
}

func TestTaskBatch_OneToAHundredTasks(t *testing.T) {
	e, h, _ := newTestServer(t)
	eq := seedEquipment(t, h)
	list := func(n int) []any {
		tasks := []any{}
		for i := range n {
			tasks = append(tasks, map[string]any{"equipment_id": eq, "name": "Task " + itoa(i), "months_interval": 1})
		}
		return tasks
	}
	for _, n := range []int{0, 101} {
		got := decode[taskRefusals](t, taskBatch(t, e, list(n)), http.StatusBadRequest)
		if got.Error != "tasks must list 1 to 100 tasks" || got.Refusals != nil {
			t.Errorf("%d tasks: %+v", n, got)
		}
	}
	if rec := sendRaw(t, e, http.MethodPost, taskBatchPath, `{"tasks": [`); rec.Code != http.StatusBadRequest {
		t.Errorf("malformed: %d", rec.Code)
	}
	if names := spaceTaskNames(t, e); len(names) != 0 {
		t.Errorf("stored: %v", names)
	}
	if rec := taskBatch(t, e, list(100)); rec.Code != http.StatusCreated {
		t.Fatalf("100 tasks: %d (%s)", rec.Code, rec.Body.String())
	}
	if names := spaceTaskNames(t, e); len(names) != 100 {
		t.Errorf("%d stored", len(names))
	}
}

// Names repeat as with the single route, unless the request refuses them.
func TestTaskBatch_DuplicateNames(t *testing.T) {
	e, h, _ := newTestServer(t)
	eq := seedEquipment(t, h)
	other := seedEquipment(t, h)
	createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Vidange été", "months_interval": 6})
	task := func(equipment int, name string) any {
		return map[string]any{"equipment_id": equipment, "name": name, "months_interval": 6}
	}
	list := []any{task(eq, " VIDANGE ÉTÉ "), task(eq, "Filter"), task(eq, "filter"), task(other, "Vidange été"), task(other, "Filter")}
	refuse := map[string]any{"refuse_duplicate_names": true}

	got := decode[taskRefusals](t, taskBatch(t, e, list, refuse), http.StatusBadRequest)
	want := []string{"0: This equipment already has a task with this name", "2: This name is twice in the list, first at place 1"}
	reasons := []string{}
	for _, r := range got.Refusals {
		reasons = append(reasons, itoa(r.Index)+": "+r.Error)
	}
	if !slices.Equal(reasons, want) {
		t.Errorf("refusals = %v, want %v", reasons, want)
	}
	if names := spaceTaskNames(t, e); len(names) != 1 {
		t.Errorf("stored: %v", names)
	}
	// The API keeps accepting such names.
	if rec := taskBatch(t, e, list); rec.Code != http.StatusCreated {
		t.Fatalf("without the refusal: %d (%s)", rec.Code, rec.Body.String())
	}
	createTaskJSON(t, e, map[string]any{"equipment_id": eq, "name": "Filter", "months_interval": 6})
}

// The same request sent twice, even at the same time, stores the tasks once.
func TestTaskBatch_TheSameRequestAtTheSameTime_StoresOnce(t *testing.T) {
	e, h, _ := newTestServer(t)
	eq := seedEquipment(t, h)
	list := []any{}
	for i := range 40 {
		list = append(list, map[string]any{"equipment_id": eq, "name": "Task " + itoa(i), "months_interval": 1})
	}
	var wg sync.WaitGroup
	codes := make([]int, 4)
	bodies := make([]string, 4)
	for i := range codes {
		wg.Add(1)
		go func() {
			defer wg.Done()
			rec := taskBatch(t, e, list, map[string]any{"refuse_duplicate_names": true})
			codes[i], bodies[i] = rec.Code, rec.Body.String()
		}()
	}
	wg.Wait()
	slices.Sort(codes)
	if !slices.Equal(codes, []int{201, 400, 400, 400}) {
		t.Errorf("codes = %v (%s)", codes, strings.Join(bodies, " "))
	}
	if names := spaceTaskNames(t, e); len(names) != 40 {
		t.Errorf("%d tasks stored, want 40", len(names))
	}
}
