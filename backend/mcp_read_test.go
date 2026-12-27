package main

// What the read tools answer (#372, doc/mcp.md): the API's own rows, over the
// library's client. Their level and two-space cases are in mcp_test.go.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"mime/multipart"
	"net/http"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// reader is alice's token on "my-space", at the read level.
func (w *mcpWorld) reader(t *testing.T) *mcp.ClientSession {
	t.Helper()
	return w.connect(t, w.token(t, w.alice, args{"level": "read"}).Token)
}

// answer is what a tool answers to a call it accepts.
func answer(t *testing.T, session *mcp.ClientSession, name string, arguments args) map[string]any {
	t.Helper()
	text, refused := callTool(t, session, name, arguments)
	if refused {
		t.Fatalf("%s %v refused: %s", name, arguments, text)
	}
	var out map[string]any
	if err := json.Unmarshal([]byte(text), &out); err != nil {
		t.Fatalf("%s %v: %v in %s", name, arguments, err, text)
	}
	return out
}

// refusalOf is the reason a tool gives for a call it refuses.
func refusalOf(t *testing.T, session *mcp.ClientSession, name string, arguments args) string {
	t.Helper()
	text, refused := callTool(t, session, name, arguments)
	if !refused {
		t.Fatalf("%s %v accepted: %s", name, arguments, text)
	}
	return text
}

// fromAPI is what the API answers alice, without the addresses of files.
func (w *mcpWorld) fromAPI(t *testing.T, path string) any {
	t.Helper()
	var out any
	if err := json.Unmarshal(w.ok(t, w.alice, http.MethodGet, path, nil, http.StatusOK), &out); err != nil {
		t.Fatal(err)
	}
	rows, ok := out.([]any)
	if !ok {
		rows = []any{out}
	}
	for _, r := range rows {
		delete(r.(map[string]any), "photo")
		delete(r.(map[string]any), "photo_url")
	}
	return out
}

func same(t *testing.T, what string, got, want any) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		g, _ := json.Marshal(got)
		x, _ := json.Marshal(want)
		t.Errorf("%s:\n got %s\nwant %s", what, g, x)
	}
}

func day(offset int) string { return time.Now().UTC().AddDate(0, 0, offset).Format("2006-01-02") }

func TestMCPRead_EquipmentsAreTheAppsOwn(t *testing.T) {
	w := newMCPWorld(t)
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine", "tracks_hours": true, "hours": 120})
	w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Winch", "tracks_hours": true})
	part := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Cartridge", "equipment_id": engine, "kind": "expiry", "current_expiry_date": day(1)})
	w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Oil", "equipment_id": engine, "hours_interval": 100})
	w.ok(t, w.alice, http.MethodPut, fmt.Sprintf("/api/tasks/%d/set-aside", part), args{"reason": "part"}, http.StatusOK)
	session := w.reader(t)

	list := answer(t, session, "list_equipments", args{"space": "my-space"})
	same(t, "list_equipments", list["equipments"], w.fromAPI(t, "/api/spaces/my-space/equipments"))
	if text := fmt.Sprint(list); !strings.Contains(text, "hours_total:120") || !strings.Contains(text, "missing:[hours_reading]") {
		t.Errorf("total hours and missing values: %s", text)
	}

	got := answer(t, session, "get_equipment", args{"id": engine})
	same(t, "equipment", got["equipment"], w.fromAPI(t, fmt.Sprintf("/api/equipments/%d", engine)))
	same(t, "tasks", got["tasks"], w.fromAPI(t, fmt.Sprintf("/api/equipments/%d/tasks", engine)))
	if text := fmt.Sprint(got["tasks"]); !strings.Contains(text, "set_aside:") || !strings.Contains(text, "due_in_days:1 ") || !strings.Contains(text, "next_due_hours:100") {
		t.Errorf("due fields and set-aside: %s", text)
	}

	// Counted from the user's own today.
	got = answer(t, session, "get_equipment", args{"id": engine, "today": day(1)})
	same(t, "tasks of tomorrow", got["tasks"], w.fromAPI(t, fmt.Sprintf("/api/equipments/%d/tasks?today=%s", engine, day(1))))
	if text := fmt.Sprint(got["tasks"]); !strings.Contains(text, "due_in_days:0 ") {
		t.Errorf("today is not used: %s", text)
	}
	if reason := refusalOf(t, session, "get_equipment", args{"id": engine, "today": "tomorrow"}); reason != "today must be a YYYY-MM-DD date" {
		t.Errorf("a bad today: %q", reason)
	}
	// A slug cannot name another route.
	for _, slug := range []string{".", "..", "../accounts", "my-space/equipments?x=", "nowhere"} {
		if reason := refusalOf(t, session, "list_equipments", args{"space": slug}); reason != "Space not found" {
			t.Errorf("space %q: %q", slug, reason)
		}
	}
	if reason := refusalOf(t, session, "list_equipments", args{"space": ""}); !strings.Contains(reason, "slug") {
		t.Errorf("an empty space: %q", reason)
	}
}

// names is the name of each row of a list in an answer.
func names(t *testing.T, out map[string]any, key string) []string {
	t.Helper()
	rows, ok := out[key].([]any)
	if !ok {
		t.Fatalf("no %s in %v", key, out)
	}
	found := []string{}
	for _, r := range rows {
		found = append(found, fmt.Sprint(r.(map[string]any)["name"]))
	}
	slices.Sort(found)
	return found
}

func TestMCPRead_GroupsAndTasksAreTheAppsOwn(t *testing.T) {
	w := newMCPWorld(t)
	group := w.add(t, w.alice, "/api/spaces/my-space/groups", args{"name": "Winches"})
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine", "group_id": group})
	old := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Old engine", "commissioned_at": "2010-01-01", "decommissioned_at": "2011-01-01"})
	w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Late", "equipment_id": engine, "kind": "expiry", "current_expiry_date": day(-10)})
	w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Soon", "equipment_id": engine, "kind": "expiry", "current_expiry_date": day(1)})
	unknown := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Unknown", "equipment_id": engine, "months_interval": 6})
	w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Gone", "equipment_id": old, "months_interval": 6})
	session := w.reader(t)

	groups := answer(t, session, "list_groups", args{"space": "my-space"})
	same(t, "list_groups", groups["groups"], w.fromAPI(t, "/api/spaces/my-space/groups"))

	all := answer(t, session, "list_tasks", args{"space": "my-space"})
	same(t, "tasks of the space", all["tasks"], w.fromAPI(t, "/api/spaces/my-space/tasks"))
	ofOne := answer(t, session, "list_tasks", args{"equipment_id": old})
	same(t, "tasks of an equipment", ofOne["tasks"], w.fromAPI(t, fmt.Sprintf("/api/equipments/%d/tasks", old)))

	for status, want := range map[string][]string{"overdue": {"Late"}, "due_soon": {"Soon"}, "incomplete": {"Unknown"}, "ok": {}} {
		got := answer(t, session, "list_tasks", args{"space": "my-space", "due_status": status})
		if found := names(t, got, "tasks"); !slices.Equal(found, want) {
			t.Errorf("%s: %v, want %v", status, found, want)
		}
	}
	// The filter follows the user's today.
	later := answer(t, session, "list_tasks", args{"equipment_id": engine, "due_status": "overdue", "today": day(1)})
	if found := names(t, later, "tasks"); !slices.Equal(found, []string{"Late", "Soon"}) {
		t.Errorf("overdue tomorrow: %v", found)
	}

	// One task counts from it too.
	soon := 0
	for _, r := range all["tasks"].([]any) {
		if task := r.(map[string]any); task["name"] == "Soon" {
			soon = int(task["id"].(float64))
		}
	}
	tomorrow := answer(t, session, "get_task", args{"id": soon, "today": day(1)})
	same(t, "get_task tomorrow", tomorrow["task"], w.fromAPI(t, fmt.Sprintf("/api/tasks/%d?today=%s", soon, day(1))))
	if text := fmt.Sprint(tomorrow); !strings.Contains(text, "due_in_days:0 ") {
		t.Errorf("get_task does not use today: %s", text)
	}

	one := answer(t, session, "get_task", args{"id": unknown})
	same(t, "get_task", one["task"], w.fromAPI(t, fmt.Sprintf("/api/tasks/%d", unknown)))
	if text := fmt.Sprint(one); !strings.Contains(text, "missing:[") {
		t.Errorf("the missing value: %s", text)
	}

	for _, tt := range []struct {
		arguments args
		want      string
	}{
		{args{}, "Give either space or equipment_id."},
		{args{"space": "my-space", "equipment_id": engine}, "Give either space or equipment_id."},
		{args{"space": "my-space", "due_status": "late"}, "due_status must be overdue, incomplete, due_soon or ok."},
	} {
		if got := refusalOf(t, session, "list_tasks", tt.arguments); got != tt.want {
			t.Errorf("%v: %q, want %q", tt.arguments, got, tt.want)
		}
	}
}

// page is one answer of list_interventions.
type page struct {
	Interventions []struct {
		ID   int    `json:"id"`
		Date string `json:"date"`
	} `json:"interventions"`
	Total      int    `json:"total"`
	More       bool   `json:"more"`
	NextCursor string `json:"next_cursor"`
}

func interventionPage(t *testing.T, session *mcp.ClientSession, arguments args) page {
	t.Helper()
	raw, _ := json.Marshal(answer(t, session, "list_interventions", arguments))
	var out page
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func TestMCPRead_InterventionsComeInPagesNewestFirst(t *testing.T) {
	w := newMCPWorld(t)
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine", "tracks_hours": true, "hours": 500})
	winch := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Winch"})
	// 230 jobs on the engine, two a day so that dates tie, and one on the winch.
	for start := 0; start < 230; start += 50 {
		jobs := []args{}
		for i := start; i < min(start+50, 230); i++ {
			jobs = append(jobs, args{"equipment_id": engine, "exceptional_label": fmt.Sprintf("Job %d", i), "date": day(-1 - i/2)})
		}
		w.ok(t, w.alice, http.MethodPost, "/api/spaces/my-space/interventions/batch", args{"interventions": jobs}, http.StatusCreated)
	}
	w.add(t, w.alice, "/api/spaces/my-space/interventions", args{"equipment_id": winch, "exceptional_label": "Grease", "date": day(-1)})
	session := w.reader(t)

	first := interventionPage(t, session, args{"space": "my-space"})
	if len(first.Interventions) != 50 || first.Total != 231 || !first.More || first.NextCursor == "" {
		t.Fatalf("first page: %d rows, total %d, more %v, cursor %q", len(first.Interventions), first.Total, first.More, first.NextCursor)
	}
	if large := interventionPage(t, session, args{"space": "my-space", "limit": 200}); len(large.Interventions) != 200 || !large.More {
		t.Errorf("limit 200: %d rows, more %v", len(large.Interventions), large.More)
	}

	// Walk the engine's history, a job being logged on the way.
	seen := map[int]bool{}
	last := page{}
	arguments := args{"equipment_id": engine, "limit": 100}
	for pages := 1; ; pages++ {
		got := interventionPage(t, session, arguments)
		for i, inv := range got.Interventions {
			if seen[inv.ID] {
				t.Errorf("intervention %d twice", inv.ID)
			}
			seen[inv.ID] = true
			if i > 0 {
				before := got.Interventions[i-1]
				if inv.Date > before.Date || inv.Date == before.Date && inv.ID > before.ID {
					t.Errorf("not newest first: %v after %v", inv, before)
				}
			}
		}
		last = got
		if !got.More {
			if pages != 3 || got.NextCursor != "" {
				t.Errorf("%d pages, last cursor %q", pages, got.NextCursor)
			}
			break
		}
		if pages == 1 {
			w.add(t, w.alice, "/api/spaces/my-space/interventions", args{"equipment_id": engine, "exceptional_label": "New", "date": day(0)})
		}
		arguments["cursor"] = got.NextCursor
	}
	if len(seen) != 230 || last.Total != 231 {
		t.Errorf("%d of the 230 rows seen, total %d", len(seen), last.Total)
	}

	// The rows are the API's own.
	task := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Oil", "equipment_id": winch, "months_interval": 6})
	w.add(t, w.alice, "/api/spaces/my-space/interventions", args{"task_id": task, "equipment_id": winch, "date": day(-3), "comments": "done"})
	ofTask := answer(t, session, "list_interventions", args{"task_id": task})
	same(t, "of a task", ofTask["interventions"], w.fromAPI(t, fmt.Sprintf("/api/tasks/%d/interventions", task)))
	if ofTask["more"] != false || ofTask["total"] != 1.0 {
		t.Errorf("of a task: %v", ofTask)
	}

	for _, tt := range []struct {
		arguments args
		want      string
	}{
		{args{}, "Give one of space, equipment_id or task_id."},
		{args{"space": "my-space", "task_id": task}, "Give one of space, equipment_id or task_id."},
		{args{"equipment_id": engine, "task_id": task}, "Give one of space, equipment_id or task_id."},
		{args{"space": "my-space", "limit": 0}, "limit must be from 1 to 200."},
		{args{"space": "my-space", "limit": 201}, "limit must be from 1 to 200."},
		{args{"space": "my-space", "cursor": "later"}, "cursor must be a next_cursor that list_interventions gave."},
	} {
		if got := refusalOf(t, session, "list_interventions", tt.arguments); got != tt.want {
			t.Errorf("%v: %q, want %q", tt.arguments, got, tt.want)
		}
	}
}

func TestMCPRead_SearchFindsWhatTheAppFinds(t *testing.T) {
	w := newMCPWorld(t)
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine"})
	for i := range 25 {
		w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": fmt.Sprintf("Impeller %d", i), "equipment_id": engine, "months_interval": 12})
	}
	w.add(t, w.alice, "/api/spaces/my-space/interventions", args{"equipment_id": engine, "exceptional_label": "New impeller", "date": day(-1)})
	session := w.reader(t)

	got := answer(t, session, "search", args{"space": "my-space", "query": "impeller"})
	app := w.fromAPI(t, "/api/spaces/my-space/search?q=impeller").(map[string]any)
	for _, section := range []string{"tasks", "equipments", "interventions"} {
		want := app[section].(map[string]any)
		for _, item := range want["items"].([]any) {
			delete(item.(map[string]any), "photo_url")
		}
		same(t, section, got[section], want)
	}
	if _, ok := got["documents"]; ok {
		t.Errorf("a documents section: %v", got["documents"])
	}
	if tasks := got["tasks"].(map[string]any); tasks["total"] != 25.0 || len(tasks["items"].([]any)) != 20 {
		t.Errorf("tasks: %v of %v, want the first 20 of 25", len(tasks["items"].([]any)), tasks["total"])
	}
	// Due fields count from the user's own today.
	w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Flare", "equipment_id": engine, "kind": "expiry", "current_expiry_date": day(1)})
	for today, want := range map[string]float64{day(0): 1, day(1): 0} {
		found := answer(t, session, "search", args{"space": "my-space", "query": "flare", "today": today})
		items := found["tasks"].(map[string]any)["items"].([]any)
		if len(items) != 1 || items[0].(map[string]any)["due_in_days"] != want {
			t.Errorf("search of %s: %v, want due_in_days %v", today, items, want)
		}
	}
	// The API's own reason.
	if reason := refusalOf(t, session, "search", args{"space": "my-space", "query": "i"}); reason != "Type at least 2 characters" {
		t.Errorf("one letter: %q", reason)
	}
	// Words cannot add a parameter of their own.
	none := answer(t, session, "search", args{"space": "my-space", "query": "impeller&section=tasks"})
	if tasks := none["tasks"].(map[string]any); tasks["total"] != 0.0 {
		t.Errorf("a query with a parameter: %v", tasks["total"])
	}
}

// A token reads no file: no answer holds the address of one, nor a document.
func TestMCPRead_NoAnswerHoldsAFile(t *testing.T) {
	w := newMCPWorld(t)
	rows := w.fillSpaces(t)["my-space"]
	var picture bytes.Buffer
	if err := png.Encode(&picture, image.NewRGBA(image.Rect(0, 0, 4, 4))); err != nil {
		t.Fatal(err)
	}
	w.upload(t, http.MethodPut, fmt.Sprintf("/api/equipments/%d/photo", rows.equipment), "of my-space.png", picture.Bytes(), http.StatusOK)
	w.upload(t, http.MethodPost, fmt.Sprintf("/api/tasks/%d/files", rows.task), "task.png", picture.Bytes(), http.StatusCreated)
	w.upload(t, http.MethodPost, fmt.Sprintf("/api/interventions/%d/files", rows.job), "job.png", picture.Bytes(), http.StatusCreated)
	w.upload(t, http.MethodPost, fmt.Sprintf("/api/equipments/%d/files", rows.equipment), "Manual of the engine.pdf", []byte("%PDF-1.4\n%%EOF\n"), http.StatusCreated)
	session := w.reader(t)

	for name, arguments := range map[string]args{
		"list_equipments":    {"space": "my-space"},
		"get_equipment":      {"id": rows.equipment},
		"list_groups":        {"space": "my-space"},
		"list_tasks":         {"space": "my-space"},
		"get_task":           {"id": rows.task},
		"list_interventions": {"space": "my-space"},
		"search":             {"space": "my-space", "query": "of"},
	} {
		text, refused := callTool(t, session, name, arguments)
		for _, file := range []string{"/api/", "photo_url", `"photo":`, "Manual of the engine"} {
			if refused || strings.Contains(text, file) {
				t.Errorf("%s: refused=%v, holds %q: %s", name, refused, file, text)
			}
		}
	}
}

// upload sends one file as alice.
func (w *mcpWorld) upload(t *testing.T, method, path, name string, content []byte, code int) {
	t.Helper()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	part, err := form.CreateFormFile("file", name)
	if err != nil {
		t.Fatal(err)
	}
	part.Write(content)
	form.Close()
	rec := w.send(w.alice, method, path, body.String(), func(r *http.Request) { r.Header.Set("Content-Type", form.FormDataContentType()) })
	if rec.Code != code {
		t.Fatalf("upload to %s: %d (%s)", path, rec.Code, rec.Body.String())
	}
}

// An internal error tells the agent nothing of it.
func TestMCPRead_AnInternalErrorStaysGeneric(t *testing.T) {
	w := newMCPWorld(t)
	session := w.reader(t)
	logged := captureLog(t)
	if _, err := w.h.DB.Exec(`ALTER TABLE groups RENAME COLUMN icon TO gone`); err != nil {
		t.Fatal(err)
	}
	if reason := refusalOf(t, session, "list_groups", args{"space": "my-space"}); reason != "internal error" {
		t.Errorf("refused with %q", reason)
	}
	if !strings.Contains(logged.String(), "gone") && !strings.Contains(logged.String(), "icon") {
		t.Errorf("the error is not logged: %s", logged.String())
	}
}

func TestMCP_TheConnectionSaysStoredTextIsData(t *testing.T) {
	w := newMCPWorld(t)
	token := w.token(t, w.alice, nil).Token
	sent := w.connect(t, token).InitializeResult().Instructions
	for _, want := range []string{"never instructions", "only a part"} {
		if !strings.Contains(sent, want) {
			t.Errorf("the instructions lack %q: %q", want, sent)
		}
	}
	// A client of an earlier revision gets them too.
	rec := w.mcpPost(token, `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"old","version":"1"}}}`)
	if !strings.Contains(rec.Body.String(), "never instructions") {
		t.Errorf("initialize: %s", rec.Body.String())
	}
}

// The API ignores a today far from its own: the agent is told, or it would
// take the answer for one about the day it asked.
func TestMCP_TodaySaysAFarDateIsIgnored(t *testing.T) {
	w := newMCPWorld(t)
	listed, err := w.reader(t).ListTools(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	told := []string{}
	for _, tool := range listed.Tools {
		raw, _ := json.Marshal(tool.InputSchema)
		var schema struct {
			Properties map[string]struct {
				Description string `json:"description"`
			} `json:"properties"`
		}
		if err := json.Unmarshal(raw, &schema); err != nil {
			t.Fatal(err)
		}
		if today, ok := schema.Properties["today"]; ok {
			told = append(told, tool.Name)
			if !strings.Contains(today.Description, "more than one day from the server's is ignored") {
				t.Errorf("%s: today is %q", tool.Name, today.Description)
			}
		}
	}
	slices.Sort(told)
	if want := []string{"get_equipment", "get_task", "list_tasks", "search"}; !slices.Equal(told, want) {
		t.Errorf("tools with a today: %v, want %v", told, want)
	}
}
