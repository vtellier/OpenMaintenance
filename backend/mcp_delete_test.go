package main

// The tools that delete (#375, doc/mcp.md, "Deleting"), over the library's
// client. Their level, two-space and log cases are in mcp_test.go and
// mcp_change_test.go.

import (
	"bytes"
	"errors"
	"image"
	"image/png"
	"io/fs"
	"mime/multipart"
	"net/http"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// deleter is alice's token on "my-space", at the delete level.
func (w *mcpWorld) deleter(t *testing.T) *mcp.ClientSession {
	t.Helper()
	return w.connect(t, w.token(t, w.alice, args{"level": "delete"}).Token)
}

// attach gives the equipment of rows a document and a photo, and its task and
// its job a photo each.
func (w *mcpWorld) attach(t *testing.T, who *http.Cookie, rows spaceRows) {
	t.Helper()
	var picture bytes.Buffer
	if err := png.Encode(&picture, image.NewRGBA(image.Rect(0, 0, 4, 4))); err != nil {
		t.Fatal(err)
	}
	for path, content := range map[string][]byte{
		"/api/equipments/" + strconv.Itoa(rows.equipment) + "/files":  []byte("%PDF-1.4 manual"),
		"/api/equipments/" + strconv.Itoa(rows.equipment) + "/photos": picture.Bytes(),
		"/api/tasks/" + strconv.Itoa(rows.task) + "/files":            picture.Bytes(),
		"/api/interventions/" + strconv.Itoa(rows.job) + "/files":     picture.Bytes(),
	} {
		name := "photo.png"
		if bytes.HasPrefix(content, []byte("%PDF")) {
			name = "manual.pdf"
		}
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		part, err := form.CreateFormFile("file", name)
		if err != nil {
			t.Fatal(err)
		}
		part.Write(content)
		form.Close()
		rec := w.send(who, http.MethodPost, path, body.String(), func(r *http.Request) { r.Header.Set("Content-Type", form.FormDataContentType()) })
		if rec.Code >= http.StatusMultipleChoices {
			t.Fatalf("upload to %s: %d (%s)", path, rec.Code, rec.Body.String())
		}
	}
}

// files are the attachments on disk.
func (w *mcpWorld) files(t *testing.T) []string {
	t.Helper()
	files := []string{}
	err := filepath.WalkDir(filepath.Join(w.h.BaseDir, "files"), func(path string, entry fs.DirEntry, err error) error {
		if errors.Is(err, fs.ErrNotExist) {
			return nil // nothing was ever uploaded
		}
		if err == nil && !entry.IsDir() {
			files = append(files, path)
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return files
}

// stored is every row and every file: what a refused deletion leaves as it was.
func (w *mcpWorld) stored(t *testing.T) string {
	t.Helper()
	return dump(t, w.h.DB) + strings.Join(w.files(t), "\n")
}

// deletions is a call of each delete tool on the rows of a space.
func deletions(slug string, rows spaceRows) map[string]args {
	return map[string]args{
		"delete_group": {"id": rows.group},
		"delete_task":  {"id": rows.task},
		// The right name of the row, so that only the space keeps it.
		"delete_equipment":    {"id": rows.equipment, "name": "Engine of " + slug},
		"delete_intervention": {"id": rows.job},
	}
}

func TestMCPDelete_AWrongLevelOrAnotherSpaceDeletesNothing(t *testing.T) {
	w := newMCPWorld(t)
	rows := w.fillSpaces(t)
	for slug, who := range map[string]*http.Cookie{"my-space": w.alice, "alices-house": w.alice, "bobs-boat": w.bob} {
		w.attach(t, who, rows[slug])
	}
	reader, writer, deleter := w.reader(t), w.writer(t), w.deleter(t)
	before := w.stored(t)
	if len(w.files(t)) < 12 {
		t.Fatalf("files = %v", w.files(t))
	}

	for tool, call := range deletions("my-space", rows["my-space"]) {
		for level, session := range map[string]*mcp.ClientSession{"read": reader, "change": writer} {
			want := "This access token's level does not allow " + tool + "."
			if text, refused := callTool(t, session, tool, call); !refused || text != want {
				t.Errorf("a %s token calling %s: refused=%v %s", level, tool, refused, text)
			}
		}
	}
	for _, other := range []string{"alices-house", "bobs-boat"} {
		for tool, call := range deletions(other, rows[other]) {
			if reason := refusalOf(t, deleter, tool, call); !strings.HasSuffix(reason, "not found") {
				t.Errorf("%s of %s: %q", tool, other, reason)
			}
		}
	}

	if after := w.stored(t); after != before {
		t.Errorf("a refused deletion changed the data:\nbefore: %s\nafter:  %s", before, after)
	}
}

func TestMCPDelete_AGroupOnlyUngroupsItsEquipments(t *testing.T) {
	w := newMCPWorld(t)
	rows := w.fillSpaces(t)["my-space"]
	winch := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Winch", "group_id": rows.group})
	w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Sail"})
	w.attach(t, w.alice, rows)
	files := w.files(t)

	out := answer(t, w.deleter(t), "delete_group", args{"id": rows.group})

	if got := out["group"].(map[string]any); got["name"] != "Group of my-space" {
		t.Errorf("group = %v", got)
	}
	ungrouped := []string{}
	for _, r := range out["equipments_ungrouped"].([]any) {
		e := r.(map[string]any)
		ungrouped = append(ungrouped, strconv.Itoa(int(e["id"].(float64)))+" "+e["name"].(string))
	}
	slices.Sort(ungrouped)
	want := []string{strconv.Itoa(rows.equipment) + " Engine of my-space", strconv.Itoa(winch) + " Winch"}
	slices.Sort(want)
	if !slices.Equal(ungrouped, want) {
		t.Errorf("ungrouped = %v, want %v", ungrouped, want)
	}
	if groups := w.fromAPI(t, "/api/spaces/my-space/groups").([]any); len(groups) != 0 {
		t.Errorf("groups = %v", groups)
	}
	equipments := w.fromAPI(t, "/api/spaces/my-space/equipments").([]any)
	if len(equipments) != 3 {
		t.Errorf("equipments = %v", equipments)
	}
	for _, e := range equipments {
		if e.(map[string]any)["group_id"] != nil {
			t.Errorf("still grouped: %v", e)
		}
	}
	w.task(t, rows.task)
	w.intervention(t, rows.job)
	if got := w.files(t); !slices.Equal(got, files) {
		t.Errorf("files = %v, want %v", got, files)
	}
}

// belongingTo are the files of a row: each owner's are in a directory of its
// own under the equipment's.
func belongingTo(files []string, collection string, id int) []string {
	part := string(filepath.Separator) + collection + string(filepath.Separator) + strconv.Itoa(id) + string(filepath.Separator)
	return slices.DeleteFunc(slices.Clone(files), func(f string) bool { return !strings.Contains(f, part) })
}

func TestMCPDelete_ATaskTakesItsInterventionsAndPhotos(t *testing.T) {
	w := newMCPWorld(t)
	rows := w.fillSpaces(t)["my-space"]
	w.attach(t, w.alice, rows)
	w.add(t, w.alice, "/api/spaces/my-space/interventions", args{"task_id": rows.task, "date": "2021-01-01"})
	kept := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Kept", "equipment_id": rows.equipment, "months_interval": 1})
	w.add(t, w.alice, "/api/spaces/my-space/interventions", args{"task_id": kept, "date": "2021-01-02"})
	all := w.files(t)
	gone := append(belongingTo(all, "tasks", rows.task), belongingTo(all, "interventions", rows.job)...)
	if len(gone) != 2 {
		t.Fatalf("the files of the task: %v among %v", gone, all)
	}

	out := answer(t, w.deleter(t), "delete_task", args{"id": rows.task})

	if got := out["task"].(map[string]any); got["name"] != "Service of my-space" || out["interventions_deleted"] != 2.0 {
		t.Errorf("answer = %v", out)
	}
	w.ok(t, w.alice, http.MethodGet, "/api/tasks/"+strconv.Itoa(rows.task), nil, http.StatusNotFound)
	w.task(t, kept)
	if left := w.interventionsOfMySpace(t); len(left) != 1 {
		t.Errorf("interventions = %v", left)
	}
	w.equipment(t, rows.equipment)
	want := slices.DeleteFunc(all, func(f string) bool { return slices.Contains(gone, f) })
	if got := w.files(t); !slices.Equal(got, want) {
		t.Errorf("files = %v, want %v", got, want)
	}
}

func TestMCPDelete_AnEquipmentNeedsItsExactName(t *testing.T) {
	w := newMCPWorld(t)
	rows := w.fillSpaces(t)["my-space"]
	w.attach(t, w.alice, rows)
	w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Winch"})
	session := w.deleter(t)
	logged := captureLog(t)
	before := w.stored(t)

	want := "That is not the name of equipment " + strconv.Itoa(rows.equipment) + ": nothing was deleted. Read it with get_equipment, and check with the user that it is the one they mean."
	for _, name := range []string{"", "Winch", "engine of my-space", "Engine of my-space ", " Engine of my-space", "Engine of"} {
		if got := refusalOf(t, session, "delete_equipment", args{"id": rows.equipment, "name": name}); got != want {
			t.Errorf("name %q: %q", name, got)
		}
	}
	// No name at all, or the name without the id.
	refusalOf(t, session, "delete_equipment", args{"id": rows.equipment})
	refusalOf(t, session, "delete_equipment", args{"name": "Engine of my-space"})

	if after := w.stored(t); after != before {
		t.Errorf("a refused deletion changed the data:\nbefore: %s\nafter:  %s", before, after)
	}
	if strings.Contains(logged.String(), "mcp: change:") {
		t.Errorf("log = %s", logged.String())
	}
}

func TestMCPDelete_AnEquipmentGoesAsInTheApp(t *testing.T) {
	w := newMCPWorld(t)
	rows := w.fillSpaces(t)["my-space"]
	w.attach(t, w.alice, rows)
	equipment := "/api/equipments/" + strconv.Itoa(rows.equipment)
	w.ok(t, w.alice, http.MethodPatch, equipment, args{"tracks_hours": true, "hours": 10}, http.StatusOK)
	// An hour-meter replacement goes with its equipment.
	w.add(t, w.alice, "/api/spaces/my-space/interventions", args{"equipment_id": rows.equipment, "exceptional_label": "New meter", "date": "2021-01-01", "hours_at": 20, "meter_start": 0})
	w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Belt", "equipment_id": rows.equipment, "months_interval": 1})
	other := w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Winch", "group_id": rows.group})
	otherTask := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Grease", "equipment_id": other, "months_interval": 1})
	w.attach(t, w.alice, spaceRows{equipment: other, task: otherTask,
		job: w.add(t, w.alice, "/api/spaces/my-space/interventions", args{"task_id": otherTask, "date": "2021-01-01"})})
	all := w.files(t)
	want := slices.DeleteFunc(slices.Clone(all), func(f string) bool { return len(belongingTo([]string{f}, "equipments", rows.equipment)) > 0 })
	if len(all)-len(want) != 4 {
		t.Fatalf("the files of the equipment: %v of %v", len(all)-len(want), all)
	}

	out := answer(t, w.deleter(t), "delete_equipment", args{"id": rows.equipment, "name": "Engine of my-space"})

	if got := out["equipment"].(map[string]any); got["name"] != "Engine of my-space" || out["tasks_deleted"] != 2.0 || out["interventions_deleted"] != 2.0 {
		t.Errorf("answer = %v", out)
	}
	w.ok(t, w.alice, http.MethodGet, equipment, nil, http.StatusNotFound)
	if tasks := w.fromAPI(t, "/api/spaces/my-space/tasks").([]any); len(tasks) != 1 || idOf(t, tasks[0]) != otherTask {
		t.Errorf("tasks = %v", tasks)
	}
	if left := w.interventionsOfMySpace(t); len(left) != 1 {
		t.Errorf("interventions = %v", left)
	}
	if groups := w.fromAPI(t, "/api/spaces/my-space/groups").([]any); len(groups) != 1 {
		t.Errorf("groups = %v", groups)
	}
	w.equipment(t, other)
	if got := w.files(t); !slices.Equal(got, want) {
		t.Errorf("files = %v, want %v", got, want)
	}
}

// inDoubt is the warning of a deletion that leaves the reading behind it.
const inDoubt = "The equipment's hour-meter reading is still 130 h, and no intervention records it any more. Tell the user to check it in the app, where a wrong reading is corrected."

// jobsAt gives an equipment that tracks hours a one-off at each reading, in
// turn, and returns their ids.
func (w *mcpWorld) jobsAt(t *testing.T, hours ...float64) (equipment int, jobs []int) {
	t.Helper()
	equipment = w.add(t, w.alice, "/api/spaces/my-space/equipments", args{"name": "Outboard", "tracks_hours": true, "hours": 100})
	for _, h := range hours {
		jobs = append(jobs, w.add(t, w.alice, "/api/spaces/my-space/interventions", args{"equipment_id": equipment, "exceptional_label": "Cleaned", "date": day(0), "hours_at": h}))
	}
	return equipment, jobs
}

func TestMCPDelete_AnInterventionSaysWhenTheReadingIsInDoubt(t *testing.T) {
	w := newMCPWorld(t)
	engine, jobs := w.jobsAt(t, 110, 130, 130)
	w.attach(t, w.alice, spaceRows{equipment: engine, job: jobs[2], task: w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": "Oil", "equipment_id": engine, "hours_interval": 100})})
	session := w.deleter(t)
	all := w.files(t)

	// Not the one behind the reading, then one of two that are.
	for _, job := range jobs[:2] {
		out := answer(t, session, "delete_intervention", args{"id": job})
		if got := out["intervention"].(map[string]any); got["exceptional_label"] != "Cleaned" || out["warning"] != nil {
			t.Errorf("answer = %v", out)
		}
	}
	if got := w.files(t); !slices.Equal(got, all) {
		t.Errorf("files = %v, want %v", got, all)
	}
	gone := belongingTo(all, "interventions", jobs[2])

	out := answer(t, session, "delete_intervention", args{"id": jobs[2]})

	if got := out["intervention"].(map[string]any); got["id"] != float64(jobs[2]) || got["hours_at"] != 130.0 || out["warning"] != inDoubt {
		t.Errorf("answer = %v", out)
	}
	if got := w.equipment(t, engine); got["hours"] != 130.0 {
		t.Errorf("the reading moved: %v", got["hours"])
	}
	if left := w.interventionsOfMySpace(t); len(left) != 0 {
		t.Errorf("interventions = %v", left)
	}
	want := slices.DeleteFunc(all, func(f string) bool { return slices.Contains(gone, f) })
	if got := w.files(t); len(gone) != 1 || !slices.Equal(got, want) {
		t.Errorf("files = %v, want %v", got, want)
	}
}

func TestMCPDelete_ATaskSaysWhenTheReadingIsInDoubt(t *testing.T) {
	w := newMCPWorld(t)
	engine, _ := w.jobsAt(t)
	task := func(name string, hours ...float64) int {
		id := w.add(t, w.alice, "/api/spaces/my-space/tasks", args{"name": name, "equipment_id": engine, "hours_interval": 100})
		for _, h := range hours {
			w.add(t, w.alice, "/api/spaces/my-space/interventions", args{"task_id": id, "date": day(0), "hours_at": h})
		}
		return id
	}
	oil, filter, belt := task("Oil", 110), task("Filter", 130, 130), task("Belt", 130)
	session := w.deleter(t)

	// Not behind the reading, then behind it with another job left that is.
	for _, id := range []int{oil, filter} {
		if out := answer(t, session, "delete_task", args{"id": id}); out["warning"] != nil {
			t.Errorf("answer = %v", out)
		}
	}
	if out := answer(t, session, "delete_task", args{"id": belt}); out["warning"] != inDoubt {
		t.Errorf("warning = %v", out["warning"])
	}
	if got := w.equipment(t, engine); got["hours"] != 130.0 {
		t.Errorf("the reading moved: %v", got["hours"])
	}
}

func TestMCPDelete_AnHourMeterReplacementIsRefused(t *testing.T) {
	w := newMCPWorld(t)
	engine, _ := w.jobsAt(t)
	meter := w.add(t, w.alice, "/api/spaces/my-space/interventions", args{"equipment_id": engine, "exceptional_label": "New meter", "date": "2021-01-01", "hours_at": 100, "meter_start": 0})
	session := w.deleter(t)
	logged := captureLog(t)
	before := w.stored(t)

	got := refusalOf(t, session, "delete_intervention", args{"id": meter})

	if want := "an hour-meter replacement is deleted in the app, not by an agent. Nothing was deleted."; got != want {
		t.Errorf("reason = %q", got)
	}
	if after := w.stored(t); after != before || strings.Contains(logged.String(), "mcp: change:") {
		t.Errorf("changed, or logged %q:\nbefore: %s\nafter:  %s", logged.String(), before, after)
	}
}

// The app's own delete answers as before: the doubt is told only when asked.
func TestDeleteIntervention_ReportsTheReadingInDoubtWhenAsked(t *testing.T) {
	w := newMCPWorld(t)
	engine, jobs := w.jobsAt(t, 110, 130)
	path := func(job int) string { return "/api/interventions/" + strconv.Itoa(job) }

	w.ok(t, w.bob, http.MethodDelete, path(jobs[0])+"?report_reading_in_doubt=true", nil, http.StatusNotFound)
	if body := w.ok(t, w.alice, http.MethodDelete, path(jobs[0])+"?report_reading_in_doubt=true", nil, http.StatusOK); strings.TrimSpace(string(body)) != "{}" {
		t.Errorf("no doubt: %s", body)
	}
	w.ok(t, w.alice, http.MethodDelete, path(jobs[0])+"?report_reading_in_doubt=true", nil, http.StatusNotFound)
	want := `{"reading_in_doubt":{"equipment_id":` + strconv.Itoa(engine) + `,"hours":130}}`
	if body := w.ok(t, w.alice, http.MethodDelete, path(jobs[1])+"?report_reading_in_doubt=true", nil, http.StatusOK); strings.TrimSpace(string(body)) != want {
		t.Errorf("in doubt: %s, want %s", body, want)
	}

	_, again := w.jobsAt(t, 130)
	if body := w.ok(t, w.alice, http.MethodDelete, path(again[0]), nil, http.StatusNoContent); len(body) != 0 {
		t.Errorf("not asked: %s", body)
	}
}
