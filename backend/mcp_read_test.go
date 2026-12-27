package main

// What the read tools answer (#372, doc/mcp.md): the API's own rows, over the
// library's client. Their level and two-space cases are in mcp_test.go.

import (
	"encoding/json"
	"fmt"
	"net/http"
	"reflect"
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
