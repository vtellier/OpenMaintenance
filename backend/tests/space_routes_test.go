package tests

import (
	"database/sql"
	"net/http"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
)

// openSpace is the one space of a fresh database ("My space"): where the
// tests seed rows with the db package.
func openSpace(t *testing.T, conn *sql.DB) db.Space {
	t.Helper()
	s, err := db.OpenInstanceSpace(conn)
	if err != nil {
		t.Fatalf("OpenInstanceSpace: %v", err)
	}
	return s
}

// twoSpaces signs alice in, the owner of "my-space", and bob, the owner of
// "bobs-boat"; neither is in the other's space.
func twoSpaces(t *testing.T) (e *echo.Echo, h *handlers.Handler, alice, bob *http.Cookie) {
	t.Helper()
	e, h, _ = newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, false)
	alice = signIn(t, e, "alice", goodPassword)
	bob = signIn(t, e, "bob", goodPassword)
	if s := createSpace(t, e, bob, "Bobs boat"); s.Slug != "bobs-boat" {
		t.Fatalf("bob's space has slug %q", s.Slug)
	}
	return e, h, alice, bob
}

func asList(t *testing.T, e *echo.Echo, who *http.Cookie, path string) []map[string]any {
	t.Helper()
	return decode[[]map[string]any](t, as(e, who, http.MethodGet, path, nil), http.StatusOK)
}

func asCreate(t *testing.T, e *echo.Echo, who *http.Cookie, path string, body map[string]any) map[string]any {
	t.Helper()
	return decode[map[string]any](t, as(e, who, http.MethodPost, path, body), http.StatusCreated)
}

// Issue #233: a list returns one space's rows, a create puts the row in the
// space of its path, and equipments and groups carry that space's slug.
func TestSpaceRoutes_ListsAndCreatesWorkOnOneSpace(t *testing.T) {
	e, _, alice, bob := twoSpaces(t)
	mine, his := "/api/spaces/my-space", "/api/spaces/bobs-boat"

	eqA := asCreate(t, e, alice, mine+"/equipments", map[string]any{"name": "Engine"})
	eqB := asCreate(t, e, bob, his+"/equipments", map[string]any{"name": "Outboard"})
	grA := asCreate(t, e, alice, mine+"/groups", map[string]any{"name": "Winches"})
	grB := asCreate(t, e, bob, his+"/groups", map[string]any{"name": "Fenders"})
	if eqA["space"] != "my-space" || eqB["space"] != "bobs-boat" || grA["space"] != "my-space" || grB["space"] != "bobs-boat" {
		t.Errorf("created rows carry %v %v %v %v, want their space's slug", eqA["space"], eqB["space"], grA["space"], grB["space"])
	}
	taskA := asCreate(t, e, alice, mine+"/tasks", map[string]any{"equipment_id": eqA["id"], "name": "Oil", "months_interval": 6})
	asCreate(t, e, bob, his+"/tasks", map[string]any{"equipment_id": eqB["id"], "name": "Prop", "months_interval": 12})
	invA := asCreate(t, e, alice, mine+"/interventions", map[string]any{"task_id": taskA["id"], "date": time.Now().Add(-time.Hour).Format(time.RFC3339)})
	asCreate(t, e, bob, his+"/interventions", map[string]any{"equipment_id": eqB["id"], "exceptional_label": "Repair", "date": time.Now().Add(-time.Hour).Format(time.RFC3339)})

	for _, tc := range []struct {
		kind    string
		who     *http.Cookie
		prefix  string
		wantIDs map[string]any
	}{
		{"equipments", alice, mine, eqA},
		{"equipments", bob, his, eqB},
		{"groups", alice, mine, grA},
		{"groups", bob, his, grB},
	} {
		list := asList(t, e, tc.who, tc.prefix+"/"+tc.kind)
		if len(list) != 1 || list[0]["id"] != tc.wantIDs["id"] {
			t.Errorf("GET %s/%s = %v, want only %v", tc.prefix, tc.kind, list, tc.wantIDs["id"])
		}
		if len(list) == 1 && list[0]["space"] == "" {
			t.Errorf("GET %s/%s: no space in %v", tc.prefix, tc.kind, list[0])
		}
	}
	if list := asList(t, e, alice, mine+"/tasks"); len(list) != 1 || list[0]["id"] != taskA["id"] {
		t.Errorf("alice's tasks = %v, want only %v", list, taskA["id"])
	}
	if list := asList(t, e, alice, mine+"/interventions"); len(list) != 1 || list[0]["id"] != invA["id"] {
		t.Errorf("alice's interventions = %v, want only %v", list, invA["id"])
	}
	if list := asList(t, e, bob, his+"/tasks"); len(list) != 1 || list[0]["name"] != "Prop" {
		t.Errorf("bob's tasks = %v, want only Prop", list)
	}
	if list := asList(t, e, bob, his+"/interventions"); len(list) != 1 || list[0]["exceptional_label"] != "Repair" {
		t.Errorf("bob's interventions = %v, want only Repair", list)
	}
}

// Issue #233: a space in the body is ignored: the path decides.
func TestSpaceRoutes_ASpaceInTheBodyIsIgnored(t *testing.T) {
	e, _, alice, _ := twoSpaces(t)

	eq := asCreate(t, e, alice, "/api/spaces/my-space/equipments", map[string]any{"name": "Engine", "space": "bobs-boat"})
	gr := asCreate(t, e, alice, "/api/spaces/my-space/groups", map[string]any{"name": "Winches", "space": "bobs-boat"})

	if eq["space"] != "my-space" || gr["space"] != "my-space" {
		t.Errorf("got equipment in %v and group in %v, want my-space", eq["space"], gr["space"])
	}
}

// Issue #233: a slug that is not one of the caller's spaces answers 404, the
// same whether the space exists or not.
func TestSpaceRoutes_ASpaceThatIsNotTheCallersIs404(t *testing.T) {
	e, _, alice, bob := twoSpaces(t)
	for _, slug := range []string{"bobs-boat", "nowhere"} {
		for _, kind := range []string{"equipments", "groups", "tasks", "interventions"} {
			path := "/api/spaces/" + slug + "/" + kind
			for _, method := range []string{http.MethodGet, http.MethodPost} {
				var body any
				if method == http.MethodPost {
					body = map[string]any{"name": "x"}
				}
				rec := as(e, alice, method, path, body)
				if rec.Code != http.StatusNotFound || errorOf(t, rec) != "Space not found" {
					t.Errorf("%s %s as alice: got %d (%s), want 404 Space not found", method, path, rec.Code, rec.Body.String())
				}
			}
		}
	}
	// Nothing was written into bob's space by the refused creates.
	if list := asList(t, e, bob, "/api/spaces/bobs-boat/equipments"); len(list) != 0 {
		t.Errorf("bob's space got %v", list)
	}
	// An account in no space is in the same case.
	e2, h2, _ := newTestServer(t)
	seedAccount(t, h2, "dave", goodPassword, true) // owns my-space
	seedAccount(t, h2, "carol", goodPassword, false)
	carol := signIn(t, e2, "carol", goodPassword)
	if rec := as(e2, carol, http.MethodGet, "/api/spaces/my-space/equipments", nil); rec.Code != http.StatusNotFound {
		t.Errorf("carol, in no space: got %d (%s), want 404", rec.Code, rec.Body.String())
	}
}

// Issue #233: the flat routes are removed.
func TestSpaceRoutes_TheFlatRoutesAreGone(t *testing.T) {
	e, _, _ := newTestServer(t)
	for _, kind := range []string{"equipments", "groups", "tasks", "interventions"} {
		for _, method := range []string{http.MethodGet, http.MethodPost} {
			if rec := do(e, method, "/api/"+kind, nil); rec.Code != http.StatusNotFound && rec.Code != http.StatusMethodNotAllowed {
				t.Errorf("%s /api/%s: got %d (%s), want it removed", method, kind, rec.Code, rec.Body.String())
			}
		}
	}
}

// Issue #233: on an open instance the routes work on its one space; any other
// slug is a space that is not the caller's.
func TestSpaceRoutes_OpenInstanceUsesItsOneSpace(t *testing.T) {
	e, _, _ := newTestServer(t)

	eq := decode[map[string]any](t, do(e, http.MethodPost, "/api/spaces/my-space/equipments", map[string]any{"name": "Engine"}), http.StatusCreated)
	list := decode[[]map[string]any](t, do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil), http.StatusOK)

	if eq["space"] != "my-space" || len(list) != 1 {
		t.Errorf("got %v and %v, want the equipment in my-space", eq, list)
	}
	if rec := do(e, http.MethodGet, "/api/spaces/other/equipments", nil); rec.Code != http.StatusNotFound {
		t.Errorf("another slug: got %d (%s), want 404", rec.Code, rec.Body.String())
	}
}

// Issue #233: group names are unique within a space, ignoring case: two spaces
// can each have a group called "Winches".
func TestSpaceRoutes_GroupNamesAreUniquePerSpace(t *testing.T) {
	e, _, alice, bob := twoSpaces(t)

	asCreate(t, e, alice, "/api/spaces/my-space/groups", map[string]any{"name": "Winches"})
	asCreate(t, e, bob, "/api/spaces/bobs-boat/groups", map[string]any{"name": "Winches"})

	rec := as(e, alice, http.MethodPost, "/api/spaces/my-space/groups", map[string]any{"name": "WINCHES"})
	if rec.Code != http.StatusConflict {
		t.Errorf("same name in the same space: got %d (%s), want 409", rec.Code, rec.Body.String())
	}
}

// Issue #233: renaming a group by id checks the name against the groups of the
// group's own space.
func TestSpaceRoutes_GroupRenameIsCheckedInItsOwnSpace(t *testing.T) {
	e, _, alice, bob := twoSpaces(t)
	asCreate(t, e, bob, "/api/spaces/bobs-boat/groups", map[string]any{"name": "Sails"})
	mine := asCreate(t, e, alice, "/api/spaces/my-space/groups", map[string]any{"name": "Winches"})

	rec := as(e, alice, http.MethodPut, "/api/groups/"+itoa(int(mine["id"].(float64))), map[string]any{"name": "Sails"})

	if rec.Code != http.StatusOK {
		t.Errorf("renaming to a name only the other space uses: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
}

// Issue #233: a create that names another row names one in the space of its
// path; a row in another space, even one of the caller's, is refused as a
// missing row, and nothing is stored.
func TestSpaceRoutes_CreatesRefuseRowsOfAnotherSpace(t *testing.T) {
	e, _, alice, _ := twoSpaces(t)
	createSpace(t, e, alice, "Second") // alice is in my-space and second
	mine, second := "/api/spaces/my-space", "/api/spaces/second"
	eq := asCreate(t, e, alice, mine+"/equipments", map[string]any{"name": "Engine"})
	gr := asCreate(t, e, alice, mine+"/groups", map[string]any{"name": "Winches"})
	task := asCreate(t, e, alice, mine+"/tasks", map[string]any{"equipment_id": eq["id"], "name": "Oil", "months_interval": 6})
	when := time.Now().Add(-time.Hour).Format(time.RFC3339)

	for _, tc := range []struct {
		name, path string
		body       map[string]any
		want       string
	}{
		{"equipment in another space's group", second + "/equipments", map[string]any{"name": "Pump", "group_id": gr["id"]}, "Group not found"},
		{"task on another space's equipment", second + "/tasks", map[string]any{"equipment_id": eq["id"], "name": "Oil", "months_interval": 6}, "equipment not found"},
		{"intervention on another space's task", second + "/interventions", map[string]any{"task_id": task["id"], "date": when}, "task not found"},
		{"exceptional intervention on another space's equipment", second + "/interventions", map[string]any{"equipment_id": eq["id"], "exceptional_label": "Repair", "date": when}, "equipment not found"},
	} {
		rec := as(e, alice, http.MethodPost, tc.path, tc.body)
		if rec.Code != http.StatusBadRequest || errorOf(t, rec) != tc.want {
			t.Errorf("%s: got %d (%s), want 400 %q", tc.name, rec.Code, rec.Body.String(), tc.want)
		}
	}
	for _, kind := range []string{"equipments", "tasks", "interventions"} {
		if list := asList(t, e, alice, second+"/"+kind); len(list) != 0 {
			t.Errorf("a refused create stored %v in second/%s", list, kind)
		}
	}
	if list := asList(t, e, alice, mine+"/interventions"); len(list) != 0 {
		t.Errorf("a refused create stored %v in my-space", list)
	}
}
