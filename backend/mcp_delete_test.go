package main

// The tools that delete (#375, doc/mcp.md, "Deleting"), over the library's
// client. Their level, two-space and log cases are in mcp_test.go and
// mcp_change_test.go.

import (
	"bytes"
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
