package main

// The tools that record work and correct rows (#374, doc/mcp.md, "Changing"),
// over the library's client. Their level, two-space and log cases are in
// mcp_test.go and mcp_change_test.go.

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// task is a task as the API answers alice.
func (w *mcpWorld) task(t *testing.T, id int) map[string]any {
	t.Helper()
	return w.fromAPI(t, fmt.Sprintf("/api/tasks/%d", id)).(map[string]any)
}

// interventionsOfMySpace are the interventions of "my-space", as the API answers
// alice.
func (w *mcpWorld) interventionsOfMySpace(t *testing.T) []any {
	t.Helper()
	return w.fromAPI(t, "/api/spaces/my-space/interventions").([]any)
}

func TestMCPRecord_LogsADaysWorkAsTheAppWould(t *testing.T) {
	w := newMCPWorld(t)
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine", "tracks_hours": true, "hours": 100})
	oil := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Oil", "equipment_id": engine, "hours_interval": 100})
	cartridge := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Cartridge", "equipment_id": engine, "kind": "expiry", "current_expiry_date": day(5)})
	w.ok(t, w.alice, http.MethodPut, fmt.Sprintf("/api/tasks/%d/set-aside", oil), args{"reason": "part"}, http.StatusOK)
	session := w.writer(t)

	out := answer(t, session, "log_interventions", args{"space": "my-space", "interventions": []any{
		args{"task_id": oil, "date": day(0), "hours_at": 130, "location": "Marina", "performed_by": "Me", "comments": "5 L"},
		args{"task_id": cartridge, "date": day(0), "expiry_date": day(700)},
		args{"equipment_id": engine, "exceptional_label": "Cleaned", "date": day(0)},
	}})

	logged := out["interventions"].([]any)
	if len(logged) != 3 || logged[0].(map[string]any)["comments"] != "5 L" || logged[2].(map[string]any)["exceptional_label"] != "Cleaned" {
		t.Fatalf("interventions = %v", logged)
	}
	if _, ok := out["undo"]; ok {
		t.Errorf("an agent cannot undo, yet the answer holds the undo: %v", out)
	}
	if stored := w.interventionsOfMySpace(t); len(stored) != 3 {
		t.Errorf("stored: %v", stored)
	}
	if got := w.equipment(t, engine); got["hours"] != 130.0 {
		t.Errorf("the reading is not raised: %v", got["hours"])
	}
	if got := w.task(t, cartridge); got["current_expiry_date"] != nil {
		t.Errorf("the expiry date of the replaced part stays: %v", got)
	}
	if got := w.task(t, oil); got["set_aside"] != nil {
		t.Errorf("still set aside: %v", got)
	}
}

func TestMCPRecord_LogsAllOrNone(t *testing.T) {
	w := newMCPWorld(t)
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine", "tracks_hours": true, "hours": 100})
	oil := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Oil", "equipment_id": engine, "hours_interval": 100})
	session := w.writer(t)
	fine := args{"task_id": oil, "date": day(0), "hours_at": 500}

	for _, tt := range []struct {
		second args
		want   string
	}{
		{args{"task_id": 999999, "date": day(0)}, "interventions[1]: task not found. Nothing was stored."},
		{args{"equipment_id": engine, "date": day(0)}, "interventions[1]: exceptional_label is required for exceptional interventions. Nothing was stored."},
		{args{"task_id": oil, "date": "yesterday"}, "interventions[1]: date must be a YYYY-MM-DD date. Nothing was stored."},
		{args{"task_id": oil, "date": day(3)}, "interventions[1]: intervention date cannot be in the future. Nothing was stored."},
		{args{"task_id": oil, "date": day(0), "hours_at": -1}, "interventions[1]: Hours cannot be negative. Nothing was stored."},
		// Recording a replacement is for the app, whatever else the job says.
		{args{"equipment_id": engine, "exceptional_label": "New meter", "date": day(0), "hours_at": 100, "meter_start": 0},
			"interventions[1]: an hour-meter replacement is recorded or changed in the app, not by an agent. Nothing was stored."},
	} {
		got := refusalOf(t, session, "log_interventions", args{"space": "my-space", "interventions": []any{fine, tt.second}})
		if got != tt.want {
			t.Errorf("%v: %q, want %q", tt.second, got, tt.want)
		}
	}
	for _, list := range [][]any{{}, slices.Repeat([]any{fine}, 51)} {
		got := refusalOf(t, session, "log_interventions", args{"space": "my-space", "interventions": list})
		if got != "interventions must list 1 to 50 jobs" {
			t.Errorf("the size of the list: %q", got)
		}
	}
	// A single job is a list too: the schema takes no job on its own.
	refusalOf(t, session, "log_interventions", args{"space": "my-space", "task_id": oil, "date": day(0)})
	if stored := w.interventionsOfMySpace(t); len(stored) != 0 {
		t.Errorf("stored: %v", stored)
	}
	if got := w.equipment(t, engine); got["hours"] != 100.0 {
		t.Errorf("hours = %v", got["hours"])
	}
}

// A task written back by an edit must not bring back the expiry date that a log
// made at the same time has cleared.
func TestMCPRecord_AnEditDoesNotRestoreTheExpiryDateALogCleared(t *testing.T) {
	w := newMCPWorld(t)
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine"})
	cartridge := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Cartridge", "equipment_id": engine, "kind": "expiry"})
	session := w.writer(t)

	// Fewer calls than a token may make in a minute.
	for i := range 30 {
		answer(t, session, "update_task", args{"id": cartridge, "current_expiry_date": day(5)})
		atOnce(t, session,
			mcp.CallToolParams{Name: "update_task", Arguments: args{"id": cartridge, "description": fmt.Sprint(i)}},
			mcp.CallToolParams{Name: "log_interventions", Arguments: args{"space": "my-space", "interventions": []any{
				args{"task_id": cartridge, "date": day(0), "expiry_date": day(700)},
			}}},
		)
		if got := w.task(t, cartridge); got["current_expiry_date"] != nil {
			t.Fatalf("call %d: the expiry date of the replaced part is back: %v", i, got)
		}
	}
}

// A job sent with its task and another equipment is refused, not moved to the
// task's: its reading would raise the wrong hour-meter.
func TestMCPRecord_AJobWithAnotherEquipmentThanItsTasksIsRefused(t *testing.T) {
	w := newMCPWorld(t)
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine", "tracks_hours": true, "hours": 100})
	other := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Other", "tracks_hours": true, "hours": 10})
	oil := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Oil", "equipment_id": engine, "hours_interval": 100})
	session := w.writer(t)

	got := refusalOf(t, session, "log_interventions", args{"space": "my-space", "interventions": []any{
		args{"task_id": oil, "equipment_id": engine, "date": day(0)},
		args{"task_id": oil, "equipment_id": other, "date": day(0), "hours_at": 7000},
	}})

	want := "interventions[1]: equipment_id of an intervention on a task is the task's: change task_id instead. Nothing was stored."
	if got != want {
		t.Errorf("%q, want %q", got, want)
	}
	if stored := w.interventionsOfMySpace(t); len(stored) != 0 {
		t.Errorf("stored: %v", stored)
	}
	if got := w.equipment(t, engine); got["hours"] != 100.0 {
		t.Errorf("hours = %v", got["hours"])
	}
	// The app's batch overwrites it, as it did.
	w.ok(t, w.alice, http.MethodPost, "/api/spaces/my-space/interventions/batch",
		args{"interventions": []any{args{"task_id": oil, "equipment_id": other, "date": day(0)}}}, http.StatusCreated)
}

// Editing a job raises the reading from its hours_at, as in the app. When the
// call sent nothing of the reading, the answer says so.
func TestMCPRecord_AnUnrelatedChangeThatRaisesTheReadingSaysSo(t *testing.T) {
	w := newMCPWorld(t)
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine", "tracks_hours": true, "hours": 100})
	id := w.add(t, w.alice, "/api/spaces/my-space/interventions", args{
		"equipment_id": engine, "exceptional_label": "Checked", "date": day(-1), "hours_at": 5000,
	})
	// The user corrects the mistyped reading, and leaves the job as it was.
	w.ok(t, w.alice, http.MethodPut, fmt.Sprintf("/api/equipments/%d/hours/correction", engine), args{"hours": 500}, http.StatusOK)
	session := w.writer(t)

	out := answer(t, session, "update_intervention", args{"id": id, "comments": "x"})

	want := "This change raised the equipment's hour-meter reading to 5000 h, the hours_at already recorded on this intervention. Tell the user to check it in the app, where a wrong reading is corrected."
	if out["warning"] != want {
		t.Errorf("warning = %v", out["warning"])
	}
	if _, ok := out["intervention"].(map[string]any)["reading_raised"]; ok {
		t.Errorf("the warning stays in the intervention: %v", out)
	}
	// Nothing raised, nothing to say; nor when the call sends the reading.
	if out := answer(t, session, "update_intervention", args{"id": id, "comments": "y"}); out["warning"] != nil {
		t.Errorf("not raised: %v", out["warning"])
	}
	if out := answer(t, session, "update_intervention", args{"id": id, "hours_at": 6000}); out["warning"] != nil {
		t.Errorf("sent: %v", out["warning"])
	}
}

// intervention is an intervention as the API answers alice.
func (w *mcpWorld) intervention(t *testing.T, id int) map[string]any {
	t.Helper()
	return w.fromAPI(t, fmt.Sprintf("/api/interventions/%d", id)).(map[string]any)
}

func TestMCPRecord_UpdatesOnlyWhatAnInterventionCallSends(t *testing.T) {
	w := newMCPWorld(t)
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine", "tracks_hours": true, "hours": 100})
	cartridge := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Cartridge", "equipment_id": engine, "kind": "expiry", "current_expiry_date": day(5)})
	id := w.add(t, w.alice, "/api/spaces/my-space/interventions", args{
		"equipment_id": engine, "exceptional_label": "Checked", "date": day(-1), "hours_at": 90, "comments": "Fine", "location": "Marina",
	})
	session := w.writer(t)

	out := answer(t, session, "update_intervention", args{"id": id, "comments": "A leak", "location": ""})

	same(t, "the answer", out["intervention"], w.intervention(t, id))
	if got := w.intervention(t, id); got["comments"] != "A leak" || got["location"] != "" || got["hours_at"] != 90.0 || got["exceptional_label"] != "Checked" || got["date"] != day(-1) {
		t.Errorf("stored: %v", got)
	}
	answer(t, session, "update_intervention", args{"id": id, "hours_at": nil})
	if got := w.intervention(t, id); got["hours_at"] != nil || got["comments"] != "A leak" {
		t.Errorf("cleared: %v", got)
	}
	// The side effects are the app's: the reading is raised, and the expiry
	// date of the part replaced is taken.
	answer(t, session, "update_intervention", args{"id": id, "hours_at": 150, "task_id": cartridge, "exceptional_label": "", "expiry_date": day(700)})
	if got := w.equipment(t, engine); got["hours"] != 150.0 {
		t.Errorf("hours = %v", got["hours"])
	}
	if got := w.task(t, cartridge); got["current_expiry_date"] != nil {
		t.Errorf("task = %v", got)
	}

	before := w.intervention(t, id)
	for _, tt := range []struct {
		arguments args
		want      string
	}{
		{args{"date": ""}, "date must be a YYYY-MM-DD date"},
		{args{"date": day(3)}, "intervention date cannot be in the future"},
		{args{"expiry_date": nil, "comments": "x"}, "expiry_date is required for an intervention on an expiry task"},
		{args{"equipment_id": 999999}, "equipment_id of an intervention on a task is the task's: change task_id instead"},
		{args{"meter_start": 0}, "an hour-meter replacement is recorded or changed in the app, not by an agent. Nothing was changed."},
	} {
		tt.arguments["id"] = id
		if got := refusalOf(t, session, "update_intervention", tt.arguments); got != tt.want {
			t.Errorf("%v: %q, want %q", tt.arguments, got, tt.want)
		}
	}
	same(t, "after the refusals", w.intervention(t, id), before)
}

func TestMCPRecord_AnHourMeterReplacementIsForTheApp(t *testing.T) {
	w := newMCPWorld(t)
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine", "tracks_hours": true, "hours": 100})
	replacement := w.add(t, w.alice, "/api/spaces/my-space/interventions", args{
		"equipment_id": engine, "exceptional_label": "New meter", "date": day(-1), "hours_at": 100, "meter_start": 0,
	})
	session := w.writer(t)
	before := w.intervention(t, replacement)

	for _, changes := range []args{
		{"comments": "x"}, {"meter_start": 5}, {"meter_start": nil}, {"hours_at": 50}, {"date": day(-2)}, {},
	} {
		changes["id"] = replacement
		got := refusalOf(t, session, "update_intervention", changes)
		if got != "an hour-meter replacement is recorded or changed in the app, not by an agent. Nothing was changed." {
			t.Errorf("%v: %q", changes, got)
		}
	}

	same(t, "the replacement", w.intervention(t, replacement), before)

	// The API reads a field whatever its case: the tools' schemas do not.
	job := w.add(t, w.alice, "/api/spaces/my-space/interventions", args{"equipment_id": engine, "exceptional_label": "x", "date": day(0)})
	for tool, arguments := range map[string]args{
		"update_intervention": {"id": job, "Meter_Start": 0},
		"log_interventions": {"space": "my-space", "interventions": []any{
			args{"equipment_id": engine, "exceptional_label": "x", "date": day(0), "hours_at": 100, "METER_START": 0},
		}},
		"update_equipment": {"id": engine, "Hours": 1},
	} {
		if got := refusalOf(t, session, tool, arguments); !strings.Contains(got, "unexpected additional properties") {
			t.Errorf("%s %v: %q", tool, arguments, got)
		}
	}
	if got := w.intervention(t, job); got["meter_start"] != nil || len(w.interventionsOfMySpace(t)) != 2 {
		t.Errorf("stored: %v", w.interventionsOfMySpace(t))
	}
}

func TestMCPRecord_AChangeThatLeavesTheReadingInDoubtSaysSo(t *testing.T) {
	w := newMCPWorld(t)
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine", "tracks_hours": true, "hours": 100})
	id := w.add(t, w.alice, "/api/spaces/my-space/interventions", args{
		"equipment_id": engine, "exceptional_label": "Checked", "date": day(-1), "hours_at": 500,
	})
	session := w.writer(t)

	if out := answer(t, session, "update_intervention", args{"id": id, "comments": "x"}); out["warning"] != nil {
		t.Errorf("no doubt: %v", out["warning"])
	}
	out := answer(t, session, "update_intervention", args{"id": id, "hours_at": 50})

	want := "The equipment's hour-meter reading is still 500 h, and no intervention records it any more. Tell the user to check it in the app, where a wrong reading is corrected."
	if out["warning"] != want {
		t.Errorf("warning = %v", out["warning"])
	}
	if got := w.equipment(t, engine); got["hours"] != 500.0 {
		t.Errorf("an agent lowered the reading: %v", got["hours"])
	}
}

func TestMCPRecord_UpdatesOnlyWhatATaskCallSends(t *testing.T) {
	w := newMCPWorld(t)
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine", "tracks_hours": true, "hours": 40})
	oil := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Oil", "equipment_id": engine, "description": "p. 12", "months_interval": 12, "hours_interval": 100})
	cartridge := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Cartridge", "equipment_id": engine, "kind": "expiry", "current_expiry_date": day(10)})
	session := w.writer(t)

	out := answer(t, session, "update_task", args{"id": oil, "name": "Oil and filter"})

	same(t, "the answer", out["task"], w.task(t, oil))
	if got := w.task(t, oil); got["name"] != "Oil and filter" || got["description"] != "p. 12" || got["months_interval"] != 12.0 || got["hours_interval"] != 100.0 {
		t.Errorf("stored: %v", got)
	}
	answer(t, session, "update_task", args{"id": oil, "description": "", "months_interval": nil})
	if got := w.task(t, oil); got["description"] != "" || got["months_interval"] != nil || got["hours_interval"] != 100.0 {
		t.Errorf("cleared: %v", got)
	}
	out = answer(t, session, "update_task", args{"id": cartridge, "today": day(1)})
	if got := out["task"].(map[string]any); got["due_in_days"] != 9.0 {
		t.Errorf("today: %v", got)
	}
	answer(t, session, "update_task", args{"id": cartridge, "current_expiry_date": ""})
	if got := w.task(t, cartridge); got["current_expiry_date"] != nil {
		t.Errorf("cleared: %v", got)
	}

	before := w.task(t, oil)
	for _, tt := range []struct {
		arguments args
		want      string
	}{
		{args{"name": ""}, "Name is required"},
		{args{"hours_interval": nil}, "at least one of hours_interval or months_interval must be set"},
		{args{"current_expiry_date": day(3)}, "current_expiry_date is only for expiry tasks"},
	} {
		tt.arguments["id"] = oil
		if got := refusalOf(t, session, "update_task", tt.arguments); got != tt.want {
			t.Errorf("%v: %q, want %q", tt.arguments, got, tt.want)
		}
	}
	// What cannot change is not a field of the tool.
	refusalOf(t, session, "update_task", args{"id": oil, "kind": "expiry"})
	refusalOf(t, session, "update_task", args{"id": oil, "equipment_id": engine})
	same(t, "after the refusals", w.task(t, oil), before)
}

// lowerRefused is what an agent is told when it sends a lower reading.
const lowerRefused = "hours cannot be lower than the current reading (100 h). An agent only raises or confirms a reading: a wrong one is corrected in the app."

func TestMCPRecord_AReadingIsRaisedOrConfirmedNeverLowered(t *testing.T) {
	w := newMCPWorld(t)
	engine := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Engine", "tracks_hours": true, "hours": 90})
	sail := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Sail"})
	session := w.writer(t)
	long := time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC)
	age := func() {
		t.Helper()
		if _, err := w.h.DB.Exec(`UPDATE equipments SET hours_updated_at = ? WHERE id = ?`, long, engine); err != nil {
			t.Fatal(err)
		}
	}
	age()

	out := answer(t, session, "update_equipment_hours", args{"id": engine, "hours": 100})

	same(t, "the answer", out["equipment"], w.equipment(t, engine))
	if got := w.equipment(t, engine); got["hours"] != 100.0 {
		t.Errorf("raised: %v", got)
	}
	age()
	answer(t, session, "update_equipment_hours", args{"id": engine, "hours": 100})
	if got := w.equipment(t, engine); got["hours"] != 100.0 || strings.HasPrefix(fmt.Sprint(got["hours_updated_at"]), "2020-") {
		t.Errorf("confirmed: %v", got)
	}

	before := w.equipment(t, engine)
	for _, hours := range []float64{99.9, 0} {
		if got := refusalOf(t, session, "update_equipment_hours", args{"id": engine, "hours": hours}); got != lowerRefused {
			t.Errorf("%v h: %q", hours, got)
		}
	}
	if got := refusalOf(t, session, "update_equipment_hours", args{"id": engine, "hours": -1}); got != "Hours cannot be negative" {
		t.Errorf("negative: %q", got)
	}
	if got := refusalOf(t, session, "update_equipment_hours", args{"id": sail, "hours": 5}); got != "equipment does not track hours" {
		t.Errorf("no hour-meter: %q", got)
	}
	refusalOf(t, session, "update_equipment_hours", args{"id": engine})
	// Off then on again with a lower reading is lowering it too.
	answer(t, session, "update_equipment", args{"id": engine, "tracks_hours": false})
	if got := refusalOf(t, session, "update_equipment", args{"id": engine, "tracks_hours": true, "hours": 5}); got != lowerRefused {
		t.Errorf("turned on lower: %q", got)
	}
	answer(t, session, "update_equipment", args{"id": engine, "tracks_hours": true})
	if got := w.equipment(t, engine); got["hours"] != before["hours"] {
		t.Errorf("hours = %v", got["hours"])
	}
}

func TestMCPRecord_GroupsAreCreatedRenamedAndFilled(t *testing.T) {
	w := newMCPWorld(t)
	winch := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Winch"})
	session := w.writer(t)

	out := answer(t, session, "create_group", args{"space": "my-space", "name": " Winches ", "icon": "⚓"})
	id := idOf(t, out["group"])
	answer(t, session, "update_equipment", args{"id": winch, "group_id": id})
	out = answer(t, session, "update_group", args{"id": id, "name": "Deck winches"})

	groups := w.fromAPI(t, "/api/spaces/my-space/groups").([]any)
	if len(groups) != 1 {
		t.Fatalf("groups = %v", groups)
	}
	same(t, "the answer", out["group"], groups[0])
	if got := groups[0].(map[string]any); got["name"] != "Deck winches" || got["icon"] != "⚓" {
		t.Errorf("stored: %v", got)
	}
	if got := w.equipment(t, winch); got["group_id"] != float64(id) {
		t.Errorf("not in the group: %v", got)
	}
	answer(t, session, "update_group", args{"id": id, "icon": ""})
	out = answer(t, session, "create_group", args{"space": "my-space", "name": "Sails"})
	if got := out["group"].(map[string]any); got["icon"] != "🗂️" {
		t.Errorf("default icon: %v", got)
	}

	const taken = "A group with this name already exists"
	for _, tt := range []struct {
		tool      string
		arguments args
		want      string
	}{
		{"create_group", args{"space": "my-space", "name": "sails"}, taken},
		{"create_group", args{"space": "my-space", "name": " "}, "Name is required"},
		{"update_group", args{"id": id, "name": "SAILS"}, taken},
		{"update_group", args{"id": id, "name": ""}, "Name is required"},
	} {
		if got := refusalOf(t, session, tt.tool, tt.arguments); got != tt.want {
			t.Errorf("%s %v: %q, want %q", tt.tool, tt.arguments, got, tt.want)
		}
	}
	if groups := w.fromAPI(t, "/api/spaces/my-space/groups").([]any); len(groups) != 2 {
		t.Errorf("groups = %v", groups)
	}
}
