package tests

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io/fs"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
	"gopkg.in/yaml.v3"
)

// The two-space cases of #233 ("Done when"): a member of space A, asking for
// anything in space B, gets the answer of a row that does not exist, and B is
// left as it was. TestTwoSpaceCases_EveryDataRouteHasOne reads openapi.yaml, so
// a route added without a case fails it.

// target names the rows a case points at: a space's slug and one row of each
// kind.
type target struct {
	slug                 string
	eq, group, task, inv int
	doc, photo           string // a document, an intervention photo
	taskPhoto            string
	eqPhoto              string // the equipment's photo
}

// replacer replaces the placeholders of a case's path with the ids of the
// rows it targets ({eq}) and with the caller's own ({my_eq}).
func (t target) replacer(mine target) *strings.Replacer {
	return strings.NewReplacer(
		"{slug}", t.slug, "{eq}", itoa(t.eq), "{group}", itoa(t.group), "{task}", itoa(t.task),
		"{inv}", itoa(t.inv), "{doc}", t.doc, "{photo}", t.photo, "{task_photo}", t.taskPhoto,
		"{eq_photo}", t.eqPhoto,
		"{my_slug}", mine.slug, "{my_eq}", itoa(mine.eq), "{my_group}", itoa(mine.group),
		"{my_task}", itoa(mine.task), "{my_inv}", itoa(mine.inv), "{my_photo}", mine.photo,
	)
}

// missing is a target that does not exist at all.
var missing = target{
	slug: "nowhere", eq: missingID, group: missingID, task: missingID, inv: missingID,
	doc: "0123456789abcdef0123456789abcdef.pdf", photo: "0123456789abcdef0123456789abcdef.png",
	taskPhoto: "0123456789abcdef0123456789abcdef.png",
	eqPhoto:   "0123456789abcdef0123456789abcdef.png",
}

// crossCase is one request of alice's against what she must not reach.
type crossCase struct {
	method string
	path   string // /api path with placeholders, see target.replacer
	body   func(t, mine target) any
	upload string // a file name: the body is a multipart upload of one file
	// ref marks a case where alice names bob's row in the body of a request on
	// her own rows: it is refused with 400 and wantError instead of 404.
	ref       bool
	wantError string
}

var pastDate = func() string { return today() }

func bodyOf(m map[string]any) func(t, mine target) any {
	return func(target, target) any { return m }
}

// crossCases are keyed like the routes of openapi.yaml: "METHOD /path".
var crossCases = map[string][]crossCase{
	"GET /spaces/{slug}/equipments": {{method: "GET", path: "/spaces/{slug}/equipments"}},
	"POST /spaces/{slug}/equipments": {
		{method: "POST", path: "/spaces/{slug}/equipments", body: bodyOf(map[string]any{"name": "x"})},
		{method: "POST", path: "/spaces/{my_slug}/equipments", ref: true, wantError: "Group not found", body: func(t, mine target) any {
			return map[string]any{"name": "x", "group_id": t.group}
		}},
	},
	"GET /spaces/{slug}/groups":  {{method: "GET", path: "/spaces/{slug}/groups"}},
	"POST /spaces/{slug}/groups": {{method: "POST", path: "/spaces/{slug}/groups", body: bodyOf(map[string]any{"name": "x"})}},
	"GET /spaces/{slug}/tasks":   {{method: "GET", path: "/spaces/{slug}/tasks"}},
	"GET /spaces/{slug}/search":  {{method: "GET", path: "/spaces/{slug}/search?q=oil"}},
	"POST /spaces/{slug}/tasks": {
		{method: "POST", path: "/spaces/{slug}/tasks", body: func(t, mine target) any {
			return map[string]any{"equipment_id": t.eq, "name": "x", "months_interval": 1}
		}},
		{method: "POST", path: "/spaces/{my_slug}/tasks", ref: true, wantError: "equipment not found", body: func(t, mine target) any {
			return map[string]any{"equipment_id": t.eq, "name": "x", "months_interval": 1}
		}},
	},
	"POST /spaces/{slug}/tasks/batch": {
		{method: "POST", path: "/spaces/{slug}/tasks/batch", body: func(t, mine target) any {
			return map[string]any{"tasks": []map[string]any{{"equipment_id": t.eq, "name": "x", "months_interval": 1}}}
		}},
		{method: "POST", path: "/spaces/{my_slug}/tasks/batch", ref: true, wantError: "equipment not found", body: func(t, mine target) any {
			return map[string]any{"tasks": []map[string]any{{"equipment_id": t.eq, "name": "x", "months_interval": 1}}}
		}},
	},
	"GET /spaces/{slug}/interventions": {{method: "GET", path: "/spaces/{slug}/interventions"}},
	"POST /spaces/{slug}/interventions": {
		{method: "POST", path: "/spaces/{slug}/interventions", body: func(t, mine target) any {
			return map[string]any{"task_id": t.task, "date": pastDate()}
		}},
		{method: "POST", path: "/spaces/{my_slug}/interventions", ref: true, wantError: "task not found", body: func(t, mine target) any {
			return map[string]any{"task_id": t.task, "date": pastDate()}
		}},
		{method: "POST", path: "/spaces/{my_slug}/interventions", ref: true, wantError: "equipment not found", body: func(t, mine target) any {
			return map[string]any{"equipment_id": t.eq, "exceptional_label": "x", "date": pastDate()}
		}},
	},
	"POST /spaces/{slug}/interventions/batch": {
		{method: "POST", path: "/spaces/{slug}/interventions/batch", body: func(t, mine target) any {
			return map[string]any{"interventions": []map[string]any{{"task_id": t.task, "date": pastDate()}}}
		}},
		{method: "POST", path: "/spaces/{my_slug}/interventions/batch", ref: true, wantError: "task not found", body: func(t, mine target) any {
			return map[string]any{"interventions": []map[string]any{{"task_id": t.task, "date": pastDate()}}}
		}},
		{method: "POST", path: "/spaces/{my_slug}/interventions/batch", ref: true, wantError: "equipment not found", body: func(t, mine target) any {
			return map[string]any{"interventions": []map[string]any{{"equipment_id": t.eq, "exceptional_label": "x", "date": pastDate()}}}
		}},
	},
	"POST /spaces/{slug}/interventions/undo": {
		// A token that names nothing changes nothing, so the control on the
		// rows' own space succeeds; the space of the path is checked first.
		{method: "POST", path: "/spaces/{slug}/interventions/undo", body: bodyOf(map[string]any{
			"interventions": []any{}, "equipments": []any{}, "tasks": []any{},
		})},
	},

	"GET /equipments/{id}":    {{method: "GET", path: "/equipments/{eq}"}},
	"DELETE /equipments/{id}": {{method: "DELETE", path: "/equipments/{eq}"}},
	"PUT /equipments/{id}": {
		{method: "PUT", path: "/equipments/{eq}", body: bodyOf(map[string]any{"name": "x"})},
		{method: "PUT", path: "/equipments/{my_eq}", ref: true, wantError: "Group not found", body: func(t, mine target) any {
			return map[string]any{"name": "x", "group_id": t.group}
		}},
	},
	"PATCH /equipments/{id}": {
		{method: "PATCH", path: "/equipments/{eq}", body: bodyOf(map[string]any{"name": "x"})},
		{method: "PATCH", path: "/equipments/{my_eq}", ref: true, wantError: "Group not found", body: func(t, mine target) any {
			return map[string]any{"group_id": t.group}
		}},
	},
	"PUT /equipments/{id}/hours":            {{method: "PUT", path: "/equipments/{eq}/hours", body: bodyOf(map[string]any{"hours": 50})}},
	"PUT /equipments/{id}/hours/correction": {{method: "PUT", path: "/equipments/{eq}/hours/correction", body: bodyOf(map[string]any{"hours": 1})}},
	"GET /equipments/{equipment_id}/files":  {{method: "GET", path: "/equipments/{eq}/files"}},
	"POST /equipments/{equipment_id}/files": {{method: "POST", path: "/equipments/{eq}/files", upload: "x.pdf"}},
	"GET /equipments/{equipment_id}/files/{filename}": {
		{method: "GET", path: "/equipments/{eq}/files/{doc}"},
	},
	"DELETE /equipments/{equipment_id}/files/{filename}": {
		{method: "DELETE", path: "/equipments/{eq}/files/{doc}"},
	},
	"GET /equipments/{equipment_id}/tasks": {{method: "GET", path: "/equipments/{eq}/tasks"}},
	"PUT /equipments/{id}/photo": {
		{method: "PUT", path: "/equipments/{eq}/photo", upload: "x.png"},
		// Alice sets her own equipment's main photo to one of bob's own ones.
		{method: "PUT", path: "/equipments/{my_eq}/photo", ref: true, wantError: "Photo not found on this equipment", body: func(t, mine target) any {
			return map[string]any{"from": "/api/equipments/" + itoa(t.eq) + "/photo/" + t.eqPhoto}
		}},
		// Alice sets her own equipment's photo from one of bob's photos.
		{method: "PUT", path: "/equipments/{my_eq}/photo", ref: true, wantError: "Photo not found on this equipment", body: func(t, mine target) any {
			return map[string]any{"from": "/api/tasks/" + itoa(t.task) + "/files/" + t.taskPhoto}
		}},
	},
	"GET /equipments/{id}/photo/{filename}": {
		{method: "GET", path: "/equipments/{eq}/photo/{eq_photo}"},
	},
	"DELETE /equipments/{id}/photo": {{method: "DELETE", path: "/equipments/{eq}/photo"}},
	"GET /equipments/{id}/photos":   {{method: "GET", path: "/equipments/{eq}/photos"}},
	"POST /equipments/{id}/photos":  {{method: "POST", path: "/equipments/{eq}/photos", upload: "x.png"}},
	"PUT /equipments/{id}/photos/order": {
		{method: "PUT", path: "/equipments/{eq}/photos/order", body: func(t, mine target) any {
			return map[string]any{"names": []string{t.eqPhoto}}
		}},
	},
	"DELETE /equipments/{id}/photos/{filename}": {
		{method: "DELETE", path: "/equipments/{eq}/photos/{eq_photo}"},
	},

	"PUT /groups/{id}":    {{method: "PUT", path: "/groups/{group}", body: bodyOf(map[string]any{"name": "renamed"})}},
	"PATCH /groups/{id}":  {{method: "PATCH", path: "/groups/{group}", body: bodyOf(map[string]any{"name": "renamed"})}},
	"DELETE /groups/{id}": {{method: "DELETE", path: "/groups/{group}"}},

	"GET /tasks/{id}":    {{method: "GET", path: "/tasks/{task}"}},
	"DELETE /tasks/{id}": {{method: "DELETE", path: "/tasks/{task}"}},
	"PUT /tasks/{id}": {
		{method: "PUT", path: "/tasks/{task}", body: func(t, mine target) any {
			return map[string]any{"equipment_id": t.eq, "name": "x", "months_interval": 1}
		}},
		{method: "PUT", path: "/tasks/{my_task}", ref: true, wantError: "equipment not found", body: func(t, mine target) any {
			return map[string]any{"equipment_id": t.eq, "name": "x", "months_interval": 1}
		}},
	},
	"PATCH /tasks/{id}": {
		{method: "PATCH", path: "/tasks/{task}", body: bodyOf(map[string]any{"name": "x"})},
		{method: "PATCH", path: "/tasks/{my_task}", ref: true, wantError: "equipment not found", body: func(t, mine target) any {
			return map[string]any{"equipment_id": t.eq}
		}},
	},
	"GET /tasks/{id}/files":  {{method: "GET", path: "/tasks/{task}/files"}},
	"POST /tasks/{id}/files": {{method: "POST", path: "/tasks/{task}/files", upload: "x.png"}},
	"PUT /tasks/{id}/set-aside": {
		{method: "PUT", path: "/tasks/{task}/set-aside", body: bodyOf(map[string]any{"reason": "part"})},
	},
	"DELETE /tasks/{id}/set-aside": {
		{method: "DELETE", path: "/tasks/{task}/set-aside"},
	},
	"GET /tasks/{id}/files/{filename}": {
		{method: "GET", path: "/tasks/{task}/files/{task_photo}"},
	},
	"DELETE /tasks/{id}/files/{filename}": {
		{method: "DELETE", path: "/tasks/{task}/files/{task_photo}"},
	},
	"GET /tasks/{task_id}/interventions": {{method: "GET", path: "/tasks/{task}/interventions"}},

	"GET /interventions/{id}":    {{method: "GET", path: "/interventions/{inv}"}},
	"DELETE /interventions/{id}": {{method: "DELETE", path: "/interventions/{inv}"}},
	"PUT /interventions/{id}": {
		{method: "PUT", path: "/interventions/{inv}", body: func(t, mine target) any {
			return map[string]any{"task_id": t.task, "date": pastDate()}
		}},
		{method: "PUT", path: "/interventions/{my_inv}", ref: true, wantError: "task not found", body: func(t, mine target) any {
			return map[string]any{"task_id": t.task, "date": pastDate()}
		}},
		{method: "PUT", path: "/interventions/{my_inv}", ref: true, wantError: "equipment not found", body: func(t, mine target) any {
			return map[string]any{"equipment_id": t.eq, "exceptional_label": "x", "date": pastDate()}
		}},
	},
	"PATCH /interventions/{id}": {
		{method: "PATCH", path: "/interventions/{inv}", body: bodyOf(map[string]any{"comments": "x"})},
		{method: "PATCH", path: "/interventions/{my_inv}", ref: true, wantError: "task not found", body: func(t, mine target) any {
			return map[string]any{"task_id": t.task}
		}},
		{method: "PATCH", path: "/interventions/{my_inv}", ref: true, wantError: "equipment not found", body: func(t, mine target) any {
			return map[string]any{"task_id": nil, "equipment_id": t.eq, "exceptional_label": "x"}
		}},
	},
	"GET /interventions/{id}/files":  {{method: "GET", path: "/interventions/{inv}/files"}},
	"POST /interventions/{id}/files": {{method: "POST", path: "/interventions/{inv}/files", upload: "x.png"}},
	"GET /interventions/{id}/files/{filename}": {
		{method: "GET", path: "/interventions/{inv}/files/{photo}"},
	},
	"DELETE /interventions/{id}/files/{filename}": {
		{method: "DELETE", path: "/interventions/{inv}/files/{photo}"},
	},
	"POST /interventions/{id}/files/{filename}/copy": {
		// The control copies the photo onto the intervention it already
		// belongs to, which the route allows: it is what makes the control
		// succeed, one intervention per space being seeded.
		{method: "POST", path: "/interventions/{inv}/files/{photo}/copy", body: func(t, mine target) any {
			return map[string]any{"intervention_ids": []int{t.inv}}
		}},
		{method: "POST", path: "/interventions/{my_inv}/files/{my_photo}/copy", ref: true, wantError: "intervention not found", body: func(t, mine target) any {
			return map[string]any{"intervention_ids": []int{t.inv}}
		}},
	},
}

// referenceRoutes are the routes whose body names another row: they must have
// a case that names one of the other space ("References between rows" of
// doc/spaces.md).
var referenceRoutes = []string{
	"POST /spaces/{slug}/equipments", "PUT /equipments/{id}", "PATCH /equipments/{id}", "PUT /equipments/{id}/photo",
	"POST /spaces/{slug}/tasks", "PUT /tasks/{id}", "PATCH /tasks/{id}",
	"POST /spaces/{slug}/tasks/batch",
	"POST /spaces/{slug}/interventions", "PUT /interventions/{id}", "PATCH /interventions/{id}",
	"POST /spaces/{slug}/interventions/batch",
	"POST /interventions/{id}/files/{filename}/copy",
}

// Routes that are not data routes. A route of openapi.yaml in none of these
// is a data route, and needs a case.
var (
	// publicRoutes are the ones openapi.yaml marks `security: []`; computed.
	// nonDataInstance act on the instance, not on a space's data: #226's.
	nonDataInstance = map[string]bool{
		"/version": true, "/update-status": true, "/update-status/check": true, "/backups": true,
		"/session": true, "/account/password": true, "/account/locale": true,
		"/set-password/lookup": true, "/set-password": true,
		"/accounts": true, "/accounts/{username}/admin": true, "/accounts/{username}/password-link": true,
		"/accounts/{username}": true,
		// The second factor's routes act on the account (#236).
		"/account/second-factor/setup": true, "/account/second-factor/confirm": true,
		"/account/second-factor/recovery-codes": true, "/account/second-factor/disable": true,
		"/session/second-factor": true,
		// The account's access tokens (#370).
		"/account/tokens": true, "/account/tokens/{id}": true,
		"/invites": true, "/invites/{id}": true, "/invite/lookup": true, "/invite": true,
	}
	// nonDataManagement manage spaces, their members and their invites: they
	// carry no row of a space.
	nonDataManagement = map[string]bool{
		"/spaces": true, "/spaces/{slug}": true,
		"/spaces/{slug}/members": true, "/spaces/{slug}/members/{username}": true,
		"/spaces/{slug}/invites": true, "/invite/join": true,
	}
)

// Issue #233: every route of openapi.yaml that acts on a space's rows has a
// two-space case, and a route added later with none fails here.
func TestTwoSpaceCases_EveryDataRouteHasOne(t *testing.T) {
	raw, err := os.ReadFile("../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var spec struct {
		Paths map[string]map[string]struct {
			Security *[]any `yaml:"security"`
		} `yaml:"paths"`
	}
	if err := yaml.Unmarshal(raw, &spec); err != nil {
		t.Fatal(err)
	}

	counts := map[string]int{}
	data := map[string]bool{}
	for path, ops := range spec.Paths {
		for method, op := range ops {
			route := strings.ToUpper(method) + " " + path
			switch {
			case op.Security != nil && len(*op.Security) == 0:
				counts["public"]++
			case nonDataManagement[path]:
				counts["spaces management"]++
			case nonDataInstance[path]:
				counts["instance"]++
			default:
				counts["data"]++
				data[route] = true
				if len(crossCases[route]) == 0 {
					t.Errorf("%s acts on a space's data and has no two-space case: add it to crossCases", route)
				}
			}
		}
	}
	for route := range crossCases {
		if !data[route] {
			t.Errorf("crossCases has %s, which is not a data route of openapi.yaml", route)
		}
	}
	for _, route := range referenceRoutes {
		has := false
		for _, c := range crossCases[route] {
			has = has || c.ref
		}
		if !has {
			t.Errorf("%s names another row in its body and has no case that names one of another space", route)
		}
	}
	t.Logf("routes of openapi.yaml: %v", counts)
}

// Issue #233: referenceRoutes is written by hand, so this reads the request
// bodies of openapi.yaml: a data route whose body has a property ending in
// _id, which names a row, must be in referenceRoutes.
func TestTwoSpaceCases_EveryReferenceFieldIsCovered(t *testing.T) {
	raw, err := os.ReadFile("../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var spec map[string]any
	if err := yaml.Unmarshal(raw, &spec); err != nil {
		t.Fatal(err)
	}
	covered := map[string]bool{}
	for _, route := range referenceRoutes {
		covered[route] = true
	}

	// resolve follows $ref until it reaches the object itself.
	resolve := func(node any) map[string]any {
		for {
			m, _ := node.(map[string]any)
			ref, _ := m["$ref"].(string)
			if ref == "" {
				return m
			}
			node = spec
			for _, part := range strings.Split(strings.TrimPrefix(ref, "#/"), "/") {
				next, _ := node.(map[string]any)
				node = next[part]
			}
		}
	}
	// idProperties lists the properties ending in _id of a schema, allOf included.
	var idProperties func(schema map[string]any) []string
	idProperties = func(schema map[string]any) []string {
		var ids []string
		props, _ := schema["properties"].(map[string]any)
		for name := range props {
			if strings.HasSuffix(name, "_id") {
				ids = append(ids, name)
			}
		}
		parts, _ := schema["allOf"].([]any)
		for _, part := range parts {
			ids = append(ids, idProperties(resolve(part))...)
		}
		return ids
	}

	checked := 0
	paths, _ := spec["paths"].(map[string]any)
	for path, item := range paths {
		if nonDataManagement[path] || nonDataInstance[path] {
			continue
		}
		ops, _ := item.(map[string]any)
		for method, op := range ops {
			opMap, _ := op.(map[string]any)
			if opMap["requestBody"] == nil {
				continue
			}
			if sec, ok := opMap["security"].([]any); ok && len(sec) == 0 {
				continue
			}
			body := resolve(opMap["requestBody"])
			content, _ := body["content"].(map[string]any)
			media, _ := content["application/json"].(map[string]any)
			if media == nil {
				continue
			}
			route := strings.ToUpper(method) + " " + path
			checked++
			if ids := idProperties(resolve(media["schema"])); len(ids) > 0 && !covered[route] {
				t.Errorf("%s has %v in its body, which names a row: add it to referenceRoutes, with a case that names a row of another space", route, ids)
			}
		}
	}
	if checked == 0 {
		t.Fatal("no request body was read: the check is blind")
	}
}

// crossWorld is two spaces on one instance: alice owns "my-space", bob owns
// "bobs-boat", each with one row of every kind.
type crossWorld struct {
	e          *echo.Echo
	h          *handlers.Handler
	dir        string
	alice, bob *http.Cookie
	a, b       target
}

func seedSpaceRows(t *testing.T, e *echo.Echo, who *http.Cookie, slug string) target {
	t.Helper()
	p := "/api/spaces/" + slug
	group := asCreate(t, e, who, p+"/groups", map[string]any{"name": "Winches"})
	eq := asCreate(t, e, who, p+"/equipments", map[string]any{
		"name": "Engine", "group_id": group["id"], "tracks_hours": true, "hours": 10,
	})
	task := asCreate(t, e, who, p+"/tasks", map[string]any{"equipment_id": eq["id"], "name": "Oil", "months_interval": 6})
	inv := asCreate(t, e, who, p+"/interventions", map[string]any{"task_id": task["id"], "date": pastDate()})
	tg := target{slug: slug, eq: int(eq["id"].(float64)), group: int(group["id"].(float64)),
		task: int(task["id"].(float64)), inv: int(inv["id"].(float64))}

	doc := upload(e, who, "/api/equipments/"+itoa(tg.eq)+"/files", "manual.pdf", []byte("%PDF-1.4 manual"))
	photo := upload(e, who, "/api/interventions/"+itoa(tg.inv)+"/files", "p.png", pngBytes)
	taskPhoto := upload(e, who, "/api/tasks/"+itoa(tg.task)+"/files", "t.png", pngBytes)
	eqPhoto := uploadMethod(e, who, http.MethodPut, "/api/equipments/"+itoa(tg.eq)+"/photo", "e.png", pngBytes)
	tg.taskPhoto = decode[map[string]any](t, taskPhoto, http.StatusCreated)["name"].(string)
	tg.doc = decode[map[string]any](t, doc, http.StatusCreated)["name"].(string)
	tg.photo = decode[map[string]any](t, photo, http.StatusCreated)["name"].(string)
	tg.eqPhoto = decode[map[string]any](t, eqPhoto, http.StatusOK)["name"].(string)
	return tg
}

func upload(e *echo.Echo, who *http.Cookie, path, filename string, content []byte) *httptest.ResponseRecorder {
	return uploadMethod(e, who, http.MethodPost, path, filename, content)
}

func uploadMethod(e *echo.Echo, who *http.Cookie, method, path, filename string, content []byte) *httptest.ResponseRecorder {
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	part, _ := w.CreateFormFile("file", filename)
	part.Write(content)
	w.Close()
	req := httptest.NewRequest(method, path, &body)
	req.RemoteAddr = localClient
	req.Header.Set(echo.HeaderContentType, w.FormDataContentType())
	if who != nil {
		req.AddCookie(who)
	}
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

func newCrossWorld(t *testing.T) crossWorld {
	t.Helper()
	e, h, dir := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, false)
	alice := signIn(t, e, "alice", goodPassword)
	bob := signIn(t, e, "bob", goodPassword)
	createSpace(t, e, bob, "Bobs boat")
	return crossWorld{
		e: e, h: h, dir: dir, alice: alice, bob: bob,
		a: seedSpaceRows(t, e, alice, "my-space"),
		b: seedSpaceRows(t, e, bob, "bobs-boat"),
	}
}

// send makes the request of c as who, pointing at tg, with mine the caller's
// own rows.
func (w crossWorld) send(c crossCase, who *http.Cookie, tg, mine target) *httptest.ResponseRecorder {
	path := "/api" + tg.replacer(mine).Replace(c.path)
	if c.upload != "" {
		content := []byte("%PDF-1.4 x")
		if strings.HasSuffix(c.upload, ".png") {
			content = pngBytes
		}
		return uploadMethod(w.e, who, c.method, path, c.upload, content)
	}
	var body any
	if c.body != nil {
		body = c.body(tg, mine)
	}
	return as(w.e, who, c.method, path, body)
}

// snapshot is every row of the data tables and every stored file, as text.
func (w crossWorld) snapshot(t *testing.T) string {
	t.Helper()
	var out strings.Builder
	for _, table := range []string{"equipments", "groups", "tasks", "interventions", "equipment_files", "equipment_photos", "task_files", "intervention_files"} {
		rows, err := w.h.DB.Query("SELECT * FROM " + table + " ORDER BY rowid")
		if err != nil {
			t.Fatalf("snapshot %s: %v", table, err)
		}
		cols, _ := rows.Columns()
		for rows.Next() {
			vals := make([]any, len(cols))
			ptrs := make([]any, len(cols))
			for i := range vals {
				ptrs[i] = &vals[i]
			}
			if err := rows.Scan(ptrs...); err != nil {
				t.Fatalf("snapshot %s: %v", table, err)
			}
			fmt.Fprintf(&out, "%s %v\n", table, vals)
		}
		rows.Close()
	}
	var files []string
	filepath.WalkDir(filepath.Join(w.dir, "files"), func(p string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			info, _ := d.Info()
			files = append(files, p+" "+strconv.FormatInt(info.Size(), 10))
		}
		return nil
	})
	sort.Strings(files)
	return out.String() + strings.Join(files, "\n")
}

// reasonOf is why a request is refused: the reason of the first task at fault
// when a batch lists them, else the error.
func reasonOf(t *testing.T, rec *httptest.ResponseRecorder) string {
	t.Helper()
	var listed taskRefusals
	if err := json.Unmarshal(rec.Body.Bytes(), &listed); err == nil && len(listed.Refusals) > 0 {
		return listed.Refusals[0].Error
	}
	return errorOf(t, rec)
}

// Issue #233: alice, who is not in bob's space, reading, changing, deleting,
// attaching to or pointing at bob's rows gets what a row that does not exist
// gets, and nothing changes.
func TestTwoSpaceCases_AMemberOfOneSpaceCannotReachTheOther(t *testing.T) {
	for route, cases := range crossCases {
		for i, c := range cases {
			t.Run(route+"#"+strconv.Itoa(i), func(t *testing.T) {
				// Control: the rows' own space is served, so that the
				// refusal below is the space's, not a mistake of the case.
				ctl := newCrossWorld(t)
				who, tg := ctl.bob, ctl.b
				if c.ref {
					who, tg = ctl.alice, ctl.a
				}
				if rec := ctl.send(c, who, tg, tg); rec.Code < 200 || rec.Code > 299 {
					t.Fatalf("control: got %d (%s), want a success", rec.Code, rec.Body.String())
				}

				w := newCrossWorld(t)
				before := w.snapshot(t)
				got := w.send(c, w.alice, w.b, w.a)
				want := w.send(c, w.alice, missing, w.a)

				wantCode := http.StatusNotFound
				if c.ref {
					wantCode = http.StatusBadRequest
				}
				if got.Code != wantCode {
					t.Errorf("got %d (%s), want %d", got.Code, got.Body.String(), wantCode)
				}
				if c.ref && reasonOf(t, got) != c.wantError {
					t.Errorf("got error %q, want %q", reasonOf(t, got), c.wantError)
				}
				if got.Code != want.Code || got.Body.String() != want.Body.String() {
					t.Errorf("a row of another space answers %d %s, a missing one %d %s",
						got.Code, got.Body.String(), want.Code, want.Body.String())
				}
				if after := w.snapshot(t); after != before {
					t.Errorf("the data changed:\nbefore:\n%s\nafter:\n%s", before, after)
				}
			})
		}
	}
}
