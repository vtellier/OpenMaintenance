package main

// The MCP server and its access tokens (#370, doc/mcp.md), over HTTP on the
// assembled server, with real tokens and the library's own client.

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/vtellier/OpenMaintenance/internal/accounts"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
	"github.com/vtellier/OpenMaintenance/internal/mcpserver"
)

const mcpPassword = "correct horse battery staple"

// toolLevels is the level case of every tool: the lowest level that has it.
// A tool added without a line here fails TestMCPTools_EveryToolHasItsCases.
var toolLevels = map[string]string{
	"list_spaces":     "read",
	"list_equipments": "read",
	"get_equipment":   "read",
	"list_groups":     "read",
	"list_tasks":      "read",
	"get_task":        "read",

	"list_interventions": "read",
	"search":             "read",

	"create_equipment": "change",
	"update_equipment": "change",
	"create_tasks":     "change",

	"log_interventions":   "change",
	"update_intervention": "change",
	"update_task":         "change",

	"update_equipment_hours": "change",
	"create_group":           "change",
	"update_group":           "change",

	"delete_group":     "delete",
	"delete_task":      "delete",
	"delete_equipment": "delete",

	"delete_intervention": "delete",
}

// toolSpaceCases is the two-space case of every tool: alice's token reaches
// "my-space" only, and calls the tool while bob's space and another space of
// alice's own exist. A tool added without a case fails
// TestMCPTools_EveryToolHasItsCases.
var toolSpaceCases = map[string]func(t *testing.T, w *mcpWorld, session *mcp.ClientSession){
	"list_spaces": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		if got := listSpaces(t, session); !slices.Equal(got, []string{"my-space"}) {
			t.Errorf("list_spaces = %v, want only my-space", got)
		}
	},
	"list_equipments": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		w.fillSpaces(t)
		reachesOnlyItsSpace(t, session, "list_equipments", args{"space": "my-space"}, args{"space": "nowhere"},
			args{"space": "alices-house"}, args{"space": "bobs-boat"})
	},
	"get_equipment": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		reachesOnlyItsSpace(t, session, "get_equipment", args{"id": rows["my-space"].equipment}, args{"id": 999999},
			args{"id": rows["alices-house"].equipment}, args{"id": rows["bobs-boat"].equipment})
	},
	"list_groups": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		w.fillSpaces(t)
		reachesOnlyItsSpace(t, session, "list_groups", args{"space": "my-space"}, args{"space": "nowhere"},
			args{"space": "alices-house"}, args{"space": "bobs-boat"})
	},
	"list_tasks": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		reachesOnlyItsSpace(t, session, "list_tasks", args{"space": "my-space"}, args{"space": "nowhere"},
			args{"space": "alices-house"}, args{"space": "bobs-boat"})
		reachesOnlyItsSpace(t, session, "list_tasks", args{"equipment_id": rows["my-space"].equipment}, args{"equipment_id": 999999},
			args{"equipment_id": rows["alices-house"].equipment}, args{"equipment_id": rows["bobs-boat"].equipment})
	},
	"get_task": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		reachesOnlyItsSpace(t, session, "get_task", args{"id": rows["my-space"].task}, args{"id": 999999},
			args{"id": rows["alices-house"].task}, args{"id": rows["bobs-boat"].task})
	},
	"list_interventions": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		reachesOnlyItsSpace(t, session, "list_interventions", args{"space": "my-space"}, args{"space": "nowhere"},
			args{"space": "alices-house"}, args{"space": "bobs-boat"})
		reachesOnlyItsSpace(t, session, "list_interventions", args{"equipment_id": rows["my-space"].equipment}, args{"equipment_id": 999999},
			args{"equipment_id": rows["alices-house"].equipment}, args{"equipment_id": rows["bobs-boat"].equipment})
		reachesOnlyItsSpace(t, session, "list_interventions", args{"task_id": rows["my-space"].task}, args{"task_id": 999999},
			args{"task_id": rows["alices-house"].task}, args{"task_id": rows["bobs-boat"].task})
	},
	"search": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		w.fillSpaces(t)
		// "of" is in every row of every space: only the space keeps them out.
		reachesOnlyItsSpace(t, session, "search", args{"space": "my-space", "query": "of"}, args{"space": "nowhere", "query": "of"},
			args{"space": "alices-house", "query": "of"}, args{"space": "bobs-boat", "query": "of"})
	},
	"create_equipment": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		in := func(slug string) args { return args{"space": slug, "name": "Boat of my-space"} }
		w.leavesTheOtherSpaces(t, func() {
			reachesOnlyItsSpace(t, session, "create_equipment", in("my-space"), in("nowhere"), in("alices-house"), in("bobs-boat"))
			for _, other := range []string{"alices-house", "bobs-boat"} {
				call := args{"space": "my-space", "name": "Winch", "group_id": rows[other].group}
				if reason := refusalOf(t, session, "create_equipment", call); reason != "Group not found" {
					t.Errorf("a group of %s: %q", other, reason)
				}
			}
		})
	},
	"update_equipment": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		in := func(id int) args { return args{"id": id, "description": "Changed"} }
		w.leavesTheOtherSpaces(t, func() {
			reachesOnlyItsSpace(t, session, "update_equipment", in(rows["my-space"].equipment), in(999999),
				in(rows["alices-house"].equipment), in(rows["bobs-boat"].equipment))
			for _, other := range []string{"alices-house", "bobs-boat"} {
				call := args{"id": rows["my-space"].equipment, "group_id": rows[other].group}
				if reason := refusalOf(t, session, "update_equipment", call); reason != "Group not found" {
					t.Errorf("a group of %s: %q", other, reason)
				}
			}
		})
	},
	"create_tasks": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		tasks := []any{args{"name": "Filter of my-space", "months_interval": 6}}
		w.leavesTheOtherSpaces(t, func() {
			reachesOnlyItsSpace(t, session, "create_tasks", args{"equipment_id": rows["my-space"].equipment, "tasks": tasks}, args{"equipment_id": 999999, "tasks": tasks},
				args{"equipment_id": rows["alices-house"].equipment, "tasks": tasks}, args{"equipment_id": rows["bobs-boat"].equipment, "tasks": tasks})
		})
	},
	"log_interventions": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		in := func(slug string, task int) args {
			return args{"space": slug, "interventions": []any{args{"task_id": task, "date": "2021-01-01", "comments": "Log of my-space"}}}
		}
		mine := rows["my-space"].task
		w.leavesTheOtherSpaces(t, func() {
			reachesOnlyItsSpace(t, session, "log_interventions", in("my-space", mine), in("nowhere", mine),
				in("alices-house", rows["alices-house"].task), in("bobs-boat", rows["bobs-boat"].task))
			// A row of another space, named from the token's own.
			for _, other := range []string{"alices-house", "bobs-boat"} {
				for want, job := range map[string]args{
					"interventions[0]: task not found. Nothing was stored.":      {"task_id": rows[other].task, "date": "2021-01-01"},
					"interventions[0]: equipment not found. Nothing was stored.": {"equipment_id": rows[other].equipment, "exceptional_label": "x", "date": "2021-01-01"},
				} {
					if got := refusalOf(t, session, "log_interventions", args{"space": "my-space", "interventions": []any{job}}); got != want {
						t.Errorf("%v of %s: %q", job, other, got)
					}
				}
			}
		})
	},
	"update_intervention": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		in := func(id int) args { return args{"id": id, "location": "Marina"} }
		w.leavesTheOtherSpaces(t, func() {
			reachesOnlyItsSpace(t, session, "update_intervention", in(rows["my-space"].job), in(999999),
				in(rows["alices-house"].job), in(rows["bobs-boat"].job))
			for _, other := range []string{"alices-house", "bobs-boat"} {
				for want, changes := range map[string]args{
					"task not found":      {"task_id": rows[other].task},
					"equipment not found": {"task_id": nil, "equipment_id": rows[other].equipment, "exceptional_label": "x"},
				} {
					changes["id"] = rows["my-space"].job
					if got := refusalOf(t, session, "update_intervention", changes); got != want {
						t.Errorf("%v of %s: %q", changes, other, got)
					}
				}
			}
		})
	},
	"update_task": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		in := func(id int) args { return args{"id": id, "description": "Changed"} }
		w.leavesTheOtherSpaces(t, func() {
			reachesOnlyItsSpace(t, session, "update_task", in(rows["my-space"].task), in(999999),
				in(rows["alices-house"].task), in(rows["bobs-boat"].task))
		})
	},
	"update_equipment_hours": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		for slug, who := range map[string]*http.Cookie{"my-space": w.alice, "alices-house": w.alice, "bobs-boat": w.bob} {
			w.ok(t, who, http.MethodPatch, fmt.Sprintf("/api/equipments/%d", rows[slug].equipment), args{"tracks_hours": true, "hours": 10}, http.StatusOK)
		}
		in := func(id int) args { return args{"id": id, "hours": 20} }
		w.leavesTheOtherSpaces(t, func() {
			reachesOnlyItsSpace(t, session, "update_equipment_hours", in(rows["my-space"].equipment), in(999999),
				in(rows["alices-house"].equipment), in(rows["bobs-boat"].equipment))
		})
	},
	"create_group": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		w.fillSpaces(t)
		in := func(slug string) args { return args{"space": slug, "name": "New group of my-space"} }
		w.leavesTheOtherSpaces(t, func() {
			reachesOnlyItsSpace(t, session, "create_group", in("my-space"), in("nowhere"), in("alices-house"), in("bobs-boat"))
		})
	},
	"update_group": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		in := func(id int) args { return args{"id": id, "icon": "⚓"} }
		w.leavesTheOtherSpaces(t, func() {
			reachesOnlyItsSpace(t, session, "update_group", in(rows["my-space"].group), in(999999),
				in(rows["alices-house"].group), in(rows["bobs-boat"].group))
		})
	},
	"delete_group": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		in := func(id int) args { return args{"id": id} }
		w.leavesTheOtherSpaces(t, func() {
			reachesOnlyItsSpace(t, session, "delete_group", in(rows["my-space"].group), in(999999),
				in(rows["alices-house"].group), in(rows["bobs-boat"].group))
		})
	},
	"delete_task": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		in := func(id int) args { return args{"id": id} }
		w.leavesTheOtherSpaces(t, func() {
			reachesOnlyItsSpace(t, session, "delete_task", in(rows["my-space"].task), in(999999),
				in(rows["alices-house"].task), in(rows["bobs-boat"].task))
		})
	},
	"delete_equipment": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		// Each with its right name: only the space keeps the others.
		in := func(id int, slug string) args { return args{"id": id, "name": "Engine of " + slug} }
		w.leavesTheOtherSpaces(t, func() {
			reachesOnlyItsSpace(t, session, "delete_equipment", in(rows["my-space"].equipment, "my-space"), in(999999, "nowhere"),
				in(rows["alices-house"].equipment, "alices-house"), in(rows["bobs-boat"].equipment, "bobs-boat"))
		})
	},
	"delete_intervention": func(t *testing.T, w *mcpWorld, session *mcp.ClientSession) {
		rows := w.fillSpaces(t)
		in := func(id int) args { return args{"id": id} }
		w.leavesTheOtherSpaces(t, func() {
			reachesOnlyItsSpace(t, session, "delete_intervention", in(rows["my-space"].job), in(999999),
				in(rows["alices-house"].job), in(rows["bobs-boat"].job))
		})
	},
}

// leavesTheOtherSpaces runs calls and checks that no row of the spaces the
// token does not reach was added, changed or removed.
func (w *mcpWorld) leavesTheOtherSpaces(t *testing.T, calls func()) {
	t.Helper()
	others := func() string {
		var all strings.Builder
		for slug, who := range map[string]*http.Cookie{"alices-house": w.alice, "bobs-boat": w.bob} {
			for _, kind := range []string{"equipments", "groups", "tasks", "interventions"} {
				all.Write(w.ok(t, who, http.MethodGet, "/api/spaces/"+slug+"/"+kind, nil, http.StatusOK))
			}
		}
		parts := strings.Split(all.String(), "\n")
		slices.Sort(parts)
		return strings.Join(parts, "\n")
	}
	before := others()
	calls()
	if after := others(); after != before {
		t.Errorf("another space changed:\nbefore: %s\nafter:  %s", before, after)
	}
}

var levels = []string{"read", "change", "delete"}

type mcpWorld struct {
	e      *echo.Echo
	h      *handlers.Handler
	url    string
	alice  *http.Cookie
	bob    *http.Cookie
	access *lockedBuffer // the request log
	mu     sync.Mutex
	clock  time.Time // zero: the real clock
}

func (w *mcpWorld) setClock(now time.Time) { w.mu.Lock(); w.clock = now; w.mu.Unlock() }

// newMCPWorld is alice (an admin, owner of "my-space" and of "alices-house")
// and bob (owner of "bobs-boat"), on the assembled server.
func newMCPWorld(t *testing.T) *mcpWorld {
	t.Helper()
	w := &mcpWorld{access: &lockedBuffer{}}
	w.e, w.h = newLoggedServer(t, true, w.access)
	w.h.Now = func() time.Time {
		w.mu.Lock()
		defer w.mu.Unlock()
		if w.clock.IsZero() {
			return time.Now()
		}
		return w.clock
	}
	srv := httptest.NewServer(w.e)
	t.Cleanup(srv.Close)
	w.url = srv.URL

	w.seed(t, "alice", true)
	w.seed(t, "bob", false)
	w.alice = w.signIn(t, "alice")
	w.bob = w.signIn(t, "bob")
	w.ok(t, w.alice, http.MethodPost, "/api/spaces", map[string]any{"name": "Alices house"}, http.StatusCreated)
	w.ok(t, w.bob, http.MethodPost, "/api/spaces", map[string]any{"name": "Bobs boat"}, http.StatusCreated)
	return w
}

func (w *mcpWorld) seed(t *testing.T, username string, admin bool) {
	t.Helper()
	acc, _, err := db.AddAccount(w.h.DB, username, admin, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	hash, err := accounts.HashPassword(mcpPassword)
	if err != nil {
		t.Fatal(err)
	}
	if err := db.SetPasswordHash(w.h.DB, acc.ID, hash); err != nil {
		t.Fatal(err)
	}
}

// send is one request from this machine.
func (w *mcpWorld) send(who *http.Cookie, method, path string, body any, edit ...func(*http.Request)) *httptest.ResponseRecorder {
	var r io.Reader
	switch b := body.(type) {
	case nil:
	case string:
		r = strings.NewReader(b)
	default:
		raw, _ := json.Marshal(b)
		r = bytes.NewReader(raw)
	}
	req := httptest.NewRequest(method, path, r)
	req.Host = "localhost"
	req.RemoteAddr = "127.0.0.1:5555"
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if who != nil {
		req.AddCookie(who)
	}
	for _, f := range edit {
		f(req)
	}
	rec := httptest.NewRecorder()
	w.e.ServeHTTP(rec, req)
	return rec
}

func (w *mcpWorld) ok(t *testing.T, who *http.Cookie, method, path string, body any, code int) []byte {
	t.Helper()
	rec := w.send(who, method, path, body)
	if rec.Code != code {
		t.Fatalf("%s %s: got %d (%s), want %d", method, path, rec.Code, rec.Body.String(), code)
	}
	return rec.Body.Bytes()
}

func (w *mcpWorld) signIn(t *testing.T, username string) *http.Cookie {
	t.Helper()
	rec := w.send(nil, http.MethodPost, "/api/session", map[string]any{"username": username, "password": mcpPassword})
	for _, c := range rec.Result().Cookies() {
		if c.Name == "om_session" {
			return c
		}
	}
	t.Fatalf("sign in %s: %d (%s)", username, rec.Code, rec.Body.String())
	return nil
}

type tokenRow struct {
	ID         int        `json:"id"`
	Token      string     `json:"token"`
	Name       string     `json:"name"`
	Level      string     `json:"level"`
	Ended      bool       `json:"ended"`
	LastUsedOn *string    `json:"last_used_on"`
	ExpiresAt  *time.Time `json:"expires_at"`
	CreatedAt  time.Time  `json:"created_at"`
	Spaces     []struct {
		Slug string `json:"slug"`
		Name string `json:"name"`
	} `json:"spaces"`
}

func newTokenBody(extra map[string]any) map[string]any {
	body := map[string]any{"name": "Claude", "spaces": []string{"my-space"}, "current_password": mcpPassword}
	for k, v := range extra {
		body[k] = v
	}
	return body
}

// token creates a token through the API.
func (w *mcpWorld) token(t *testing.T, who *http.Cookie, extra map[string]any) tokenRow {
	t.Helper()
	var out tokenRow
	if err := json.Unmarshal(w.ok(t, who, http.MethodPost, "/api/account/tokens", newTokenBody(extra), http.StatusCreated), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func (w *mcpWorld) tokens(t *testing.T, who *http.Cookie) []tokenRow {
	t.Helper()
	var out []tokenRow
	if err := json.Unmarshal(w.ok(t, who, http.MethodGet, "/api/account/tokens", nil, http.StatusOK), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

type bearer string

func (b bearer) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("Authorization", "Bearer "+string(b))
	return http.DefaultTransport.RoundTrip(r)
}

// connect is the library's own client, with a token.
func (w *mcpWorld) connect(t *testing.T, token string) *mcp.ClientSession {
	t.Helper()
	client := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil)
	session, err := client.Connect(context.Background(), &mcp.StreamableClientTransport{
		Endpoint:             w.url + "/mcp",
		HTTPClient:           &http.Client{Transport: bearer(token)},
		DisableStandaloneSSE: true,
		MaxRetries:           -1,
	}, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { session.Close() })
	return session
}

func toolNames(t *testing.T, session *mcp.ClientSession) []string {
	t.Helper()
	res, err := session.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatalf("tools/list: %v", err)
	}
	names := []string{}
	for _, tool := range res.Tools {
		names = append(names, tool.Name)
	}
	return names
}

func listSpaces(t *testing.T, session *mcp.ClientSession) []string {
	t.Helper()
	res, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: "list_spaces"})
	if err != nil {
		t.Fatalf("list_spaces: %v", err)
	}
	raw, _ := json.Marshal(res.StructuredContent)
	if res.IsError {
		t.Fatalf("list_spaces refused: %s", raw)
	}
	var out struct {
		Spaces []struct{ Slug, Name string } `json:"spaces"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatal(err)
	}
	slugs := []string{}
	for _, s := range out.Spaces {
		slugs = append(slugs, s.Slug)
	}
	return slugs
}

const callListSpaces = `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_spaces","arguments":{}}}`

// mcpPost is one raw request to /mcp, as curl sends it.
func (w *mcpWorld) mcpPost(token, body string, edit ...func(*http.Request)) *httptest.ResponseRecorder {
	return w.send(nil, http.MethodPost, "/mcp", body, append([]func(*http.Request){func(r *http.Request) {
		r.Header.Set("Accept", "application/json, text/event-stream")
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
	}}, edit...)...)
}

// captureLog collects what the server logs while the test runs.
func captureLog(t *testing.T) *lockedBuffer {
	t.Helper()
	buf := &lockedBuffer{}
	log.SetOutput(buf)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	return buf
}

// dump is every value of every table, to look for what must not be stored.
func dump(t *testing.T, conn *sql.DB) string {
	t.Helper()
	tables := []string{}
	rows, err := conn.Query(`SELECT name FROM sqlite_master WHERE type = 'table'`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var name string
		rows.Scan(&name)
		tables = append(tables, name)
	}
	rows.Close()
	var out strings.Builder
	for _, table := range tables {
		rows, err := conn.Query(`SELECT * FROM "` + table + `"`)
		if err != nil {
			t.Fatal(err)
		}
		cols, _ := rows.Columns()
		for rows.Next() {
			values := make([]any, len(cols))
			dest := make([]any, len(cols))
			for i := range values {
				dest[i] = &values[i]
			}
			rows.Scan(dest...)
			for _, v := range values {
				if b, ok := v.([]byte); ok {
					v = string(b)
				}
				fmt.Fprintf(&out, "%v|", v)
			}
		}
		rows.Close()
	}
	return out.String()
}

func TestAccessTokens_CreateListRevoke(t *testing.T) {
	w := newMCPWorld(t)
	logged := captureLog(t)

	made := w.token(t, w.alice, nil)

	if !strings.HasPrefix(made.Token, "omt_") || len(made.Token) != 4+43 {
		t.Fatalf("token %q is not omt_ and 32 bytes", made.Token)
	}
	if made.Level != "change" || made.Name != "Claude" || len(made.Spaces) != 1 || made.Spaces[0].Name != "My space" {
		t.Errorf("made %+v", made)
	}
	if made.ExpiresAt == nil || made.ExpiresAt.Sub(made.CreatedAt) != 90*24*time.Hour {
		t.Errorf("by default it ends %v, want 90 days after %v", made.ExpiresAt, made.CreatedAt)
	}
	list := w.ok(t, w.alice, http.MethodGet, "/api/account/tokens", nil, http.StatusOK)
	if strings.Contains(string(list), "omt_") || strings.Contains(string(list), `"token"`) {
		t.Errorf("the list holds the token: %s", list)
	}
	if strings.Contains(dump(t, w.h.DB), strings.TrimPrefix(made.Token, "omt_")) {
		t.Error("the database holds the token in clear")
	}
	if rows := w.tokens(t, w.bob); len(rows) != 0 {
		t.Errorf("bob sees %v", rows)
	}

	// Another account's token is not there.
	path := fmt.Sprintf("/api/account/tokens/%d", made.ID)
	w.ok(t, w.bob, http.MethodDelete, path, nil, http.StatusNotFound)
	if rec := w.mcpPost(made.Token, callListSpaces); rec.Code != http.StatusOK {
		t.Fatalf("after bob's refused revoke: %d (%s)", rec.Code, rec.Body.String())
	}
	w.ok(t, w.alice, http.MethodDelete, path, nil, http.StatusNoContent)
	w.ok(t, w.alice, http.MethodDelete, path, nil, http.StatusNotFound)
	if rec := w.mcpPost(made.Token, callListSpaces); rec.Code != http.StatusUnauthorized {
		t.Errorf("revoked token: %d (%s)", rec.Code, rec.Body.String())
	}
	if strings.Contains(logged.String()+w.access.String(), strings.TrimPrefix(made.Token, "omt_")) {
		t.Errorf("the token reached the log:\n%s%s", logged.String(), w.access.String())
	}
}

func TestAccessTokens_WhatCreatingRefuses(t *testing.T) {
	w := newMCPWorld(t)
	tests := []struct {
		name  string
		extra map[string]any
		code  int
		want  string
	}{
		{"no name", map[string]any{"name": "   "}, 400, "name"},
		{"long name", map[string]any{"name": strings.Repeat("é", 101)}, 400, "name"},
		{"a line break in the name", map[string]any{"name": "a\nb"}, 400, "name"},
		{"unknown level", map[string]any{"level": "admin"}, 400, "level"},
		{"empty level", map[string]any{"level": ""}, 400, "level"},
		{"unknown lifetime", map[string]any{"lifetime": "2y"}, 400, "lifetime"},
		{"no space", map[string]any{"spaces": []string{}}, 400, "space"},
		{"unknown space", map[string]any{"spaces": []string{"nowhere"}}, 400, "Space not found"},
		{"bob's space", map[string]any{"spaces": []string{"my-space", "bobs-boat"}}, 400, "Space not found"},
		{"wrong password", map[string]any{"current_password": "wrong password here"}, 400, "current password"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rec := w.send(w.alice, http.MethodPost, "/api/account/tokens", newTokenBody(tt.extra))
			if rec.Code != tt.code || !strings.Contains(rec.Body.String(), tt.want) {
				t.Errorf("got %d (%s), want %d about %q", rec.Code, rec.Body.String(), tt.code, tt.want)
			}
		})
	}
	if rows := w.tokens(t, w.alice); len(rows) != 0 {
		t.Errorf("a refused create left %v", rows)
	}
}

func TestAccessTokens_LifetimesAndTheCapOfTwenty(t *testing.T) {
	w := newMCPWorld(t)
	for lifetime, days := range map[string]int{"30d": 30, "90d": 90} {
		made := w.token(t, w.alice, map[string]any{"lifetime": lifetime})
		if made.ExpiresAt == nil || made.ExpiresAt.Sub(made.CreatedAt) != time.Duration(days)*24*time.Hour {
			t.Errorf("%s ends %v", lifetime, made.ExpiresAt)
		}
	}
	if made := w.token(t, w.alice, map[string]any{"lifetime": "1y"}); made.ExpiresAt == nil || !made.ExpiresAt.Equal(made.CreatedAt.AddDate(1, 0, 0)) {
		t.Errorf("1y ends %v", made.ExpiresAt)
	}
	if made := w.token(t, w.alice, map[string]any{"lifetime": "none"}); made.ExpiresAt != nil {
		t.Errorf("none ends %v", made.ExpiresAt)
	}
	for i := 4; i < 20; i++ {
		w.token(t, w.alice, nil)
	}
	// Ended ones count.
	w.setClock(time.Now().AddDate(0, 2, 0))
	w.ok(t, w.alice, http.MethodPost, "/api/account/tokens", newTokenBody(nil), http.StatusConflict)
	ended := 0
	for _, r := range w.tokens(t, w.alice) {
		if r.Ended {
			ended++
		}
	}
	if ended != 1 {
		t.Errorf("%d tokens marked ended, want the 30-day one", ended)
	}
	w.token(t, w.bob, map[string]any{"spaces": []string{"bobs-boat"}})
}

func TestAccessTokens_GuessingThePasswordWaits(t *testing.T) {
	w := newMCPWorld(t)
	captureLog(t)
	wrong := newTokenBody(map[string]any{"current_password": "wrong password here"})
	for i := range 5 {
		rec := w.send(w.alice, http.MethodPost, "/api/account/tokens", wrong)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("failure %d: %d (%s)", i+1, rec.Code, rec.Body.String())
		}
	}
	rec := w.send(w.alice, http.MethodPost, "/api/account/tokens", newTokenBody(nil))
	if rec.Code != http.StatusTooManyRequests || rec.Header().Get("Retry-After") == "" {
		t.Errorf("after 5 failures: %d (%s)", rec.Code, rec.Body.String())
	}
}

func TestAccessTokens_AnOpenInstance(t *testing.T) {
	e, _ := newFullServer(t, false)
	w := &mcpWorld{e: e}
	w.ok(t, nil, http.MethodGet, "/api/account/tokens", nil, http.StatusUnauthorized)
	w.ok(t, nil, http.MethodPost, "/api/account/tokens", newTokenBody(nil), http.StatusUnauthorized)
	w.ok(t, nil, http.MethodDelete, "/api/account/tokens/1", nil, http.StatusUnauthorized)
	rec := w.mcpPost("", callListSpaces)
	if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "account") {
		t.Errorf("/mcp on an open instance: %d (%s), want 403 with the reason", rec.Code, rec.Body.String())
	}
}

func TestMCP_TheClientConnectsAndListsTheTokensSpaces(t *testing.T) {
	w := newMCPWorld(t)
	session := w.connect(t, w.token(t, w.alice, nil).Token)

	if got := listSpaces(t, session); !slices.Equal(got, []string{"my-space"}) {
		t.Errorf("list_spaces = %v", got)
	}
	both := w.connect(t, w.token(t, w.alice, map[string]any{"spaces": []string{"my-space", "alices-house", "my-space"}}).Token)
	if got := listSpaces(t, both); !slices.Equal(got, []string{"alices-house", "my-space"}) {
		t.Errorf("list_spaces = %v", got)
	}
	res, err := session.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, tool := range res.Tools {
		a := tool.Annotations
		if a == nil || a.ReadOnlyHint != (toolLevels[tool.Name] == "read") || a.DestructiveHint == nil || *a.DestructiveHint != (toolLevels[tool.Name] == "delete" || strings.HasPrefix(tool.Name, "update_")) {
			t.Errorf("%s annotations = %+v", tool.Name, a)
		}
		if tool.Description == "" {
			t.Errorf("%s has no description", tool.Name)
		}
	}
	if res.CacheScope != "private" {
		t.Errorf("cacheScope = %q: the list depends on the token", res.CacheScope)
	}
}

// A client of an earlier revision: initialize, then a call, without a session.
func TestMCP_AnEarlierProtocolRevisionWorks(t *testing.T) {
	w := newMCPWorld(t)
	token := w.token(t, w.alice, nil).Token

	rec := w.mcpPost(token, `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"old","version":"1"}}}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"protocolVersion":"2025-06-18"`) || rec.Header().Get("Mcp-Session-Id") != "" {
		t.Fatalf("initialize: %d %v (%s)", rec.Code, rec.Header(), rec.Body.String())
	}
	rec = w.mcpPost(token, callListSpaces, func(r *http.Request) { r.Header.Set("Mcp-Protocol-Version", "2025-06-18") })
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "my-space") || !strings.HasPrefix(rec.Header().Get("Content-Type"), "application/json") {
		t.Errorf("tools/call: %d (%s)", rec.Code, rec.Body.String())
	}
}

func TestMCPTools_EveryToolHasItsCases(t *testing.T) {
	w := newMCPWorld(t)
	all := toolNames(t, w.connect(t, w.token(t, w.alice, map[string]any{"level": "delete"}).Token))
	for _, name := range all {
		if toolLevels[name] == "" {
			t.Errorf("tool %s has no level case: add it to toolLevels", name)
		}
		if toolSpaceCases[name] == nil {
			t.Errorf("tool %s has no two-space case: add it to toolSpaceCases", name)
		}
		if toolLevels[name] != "read" && toolChangeCases[name] == nil {
			t.Errorf("tool %s changes and has no log case: add it to toolChangeCases", name)
		}
	}
	for name := range toolChangeCases {
		if !slices.Contains(all, name) || toolLevels[name] == "read" {
			t.Errorf("toolChangeCases has %s, which is not a tool that changes", name)
		}
	}
	for name := range toolLevels {
		if !slices.Contains(all, name) {
			t.Errorf("toolLevels has %s, which is not a tool", name)
		}
	}
	for name := range toolSpaceCases {
		if !slices.Contains(all, name) {
			t.Errorf("toolSpaceCases has %s, which is not a tool", name)
		}
	}
}

func TestMCPTools_TheListFollowsTheLevel(t *testing.T) {
	w := newMCPWorld(t)
	for i, level := range levels {
		session := w.connect(t, w.token(t, w.alice, map[string]any{"level": level}).Token)
		got := toolNames(t, session)
		for name, min := range toolLevels {
			if want := slices.Index(levels, min) <= i; slices.Contains(got, name) != want {
				t.Errorf("a %s token lists %v: %s listed should be %v", level, got, name, want)
			}
		}
	}
}

// Every level against every tool: the call itself, not only the list.
func TestMCPTools_EveryCallFollowsTheLevel(t *testing.T) {
	w := newMCPWorld(t)
	for i, level := range levels {
		session := w.connect(t, w.token(t, w.alice, map[string]any{"level": level}).Token)
		for name, min := range toolLevels {
			// Without arguments a tool may refuse for what it lacks, which
			// says that the level let the call through.
			text, _ := callTool(t, session, name, args{})
			if refused := strings.Contains(text, "level does not allow"); refused == (slices.Index(levels, min) <= i) {
				t.Errorf("a %s token calling %s: %s", level, name, text)
			}
		}
	}
}

func TestMCPTools_StayInTheTokensSpaces(t *testing.T) {
	for name, run := range toolSpaceCases {
		t.Run(name, func(t *testing.T) {
			w := newMCPWorld(t)
			run(t, w, w.connect(t, w.token(t, w.alice, map[string]any{"level": "delete"}).Token))
		})
	}
}

func TestMCP_EveryBadTokenGetsTheSame401(t *testing.T) {
	w := newMCPWorld(t)
	ended := w.token(t, w.alice, map[string]any{"lifetime": "30d"}).Token
	revoked := w.token(t, w.alice, nil)
	w.ok(t, w.alice, http.MethodDelete, fmt.Sprintf("/api/account/tokens/%d", revoked.ID), nil, http.StatusNoContent)
	unknown, _, _ := accounts.NewToken()
	w.setClock(time.Now().AddDate(0, 0, 31))
	logged := captureLog(t)

	var first string
	for name, header := range map[string]string{
		"none": "", "unknown": "Bearer omt_" + unknown, "no prefix": "Bearer " + unknown,
		"garbage": "Bearer omt_x", "basic": "Basic YWxpY2U6cGFzcw==", "ended": "Bearer " + ended,
		"revoked": "Bearer " + revoked.Token, "a session": "Bearer " + w.alice.Value,
	} {
		rec := w.mcpPost("", callListSpaces, func(r *http.Request) {
			if header != "" {
				r.Header.Set("Authorization", header)
			}
		})
		answer := fmt.Sprintf("%d %q %s", rec.Code, rec.Header().Values("WWW-Authenticate"), rec.Body.String())
		if rec.Code != http.StatusUnauthorized || rec.Header().Get("WWW-Authenticate") != "Bearer" {
			t.Errorf("%s: %s", name, answer)
		}
		if first == "" {
			first = answer
		} else if answer != first {
			t.Errorf("%s answers %s, another %s", name, answer, first)
		}
	}
	// The session cookie opens nothing here.
	if rec := w.send(w.alice, http.MethodPost, "/mcp", callListSpaces); rec.Code != http.StatusUnauthorized {
		t.Errorf("a session cookie on /mcp: %d", rec.Code)
	}
	lines := logged.String()
	if !strings.Contains(lines, "mcp: token refused: ip=127.0.0.1") {
		t.Errorf("the refusals are not logged: %s", lines)
	}
	for _, secret := range []string{unknown, strings.TrimPrefix(ended, "omt_"), w.alice.Value} {
		if strings.Contains(lines+w.access.String(), secret) {
			t.Error("a token or a session reached the log")
		}
	}
}

func TestMCP_ATokenOpensNothingOnTheAPI(t *testing.T) {
	w := newMCPWorld(t)
	token := w.token(t, w.alice, map[string]any{"level": "delete"}).Token
	withToken := func(r *http.Request) {
		r.Header.Set("Authorization", "Bearer "+token)
		r.AddCookie(&http.Cookie{Name: "om_session", Value: strings.TrimPrefix(token, "omt_")})
	}
	for _, path := range []string{"/api/spaces", "/api/account/tokens", "/api/accounts", "/api/session"} {
		if rec := w.send(nil, http.MethodGet, path, nil, withToken); rec.Code != http.StatusUnauthorized {
			t.Errorf("GET %s with a token: %d (%s)", path, rec.Code, rec.Body.String())
		}
	}
}

func TestMCP_PlainHTTPFromAPublicAddressIsRefused(t *testing.T) {
	w := newMCPWorld(t)
	token := w.token(t, w.alice, nil).Token
	public := func(r *http.Request) { r.RemoteAddr = "203.0.113.7:4444" }

	if rec := w.mcpPost(token, callListSpaces, public); rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "HTTPS") {
		t.Errorf("/mcp over plain HTTP: %d (%s)", rec.Code, rec.Body.String())
	}
	if rec := w.send(w.alice, http.MethodPost, "/api/account/tokens", newTokenBody(nil), public); rec.Code != http.StatusForbidden {
		t.Errorf("creating over plain HTTP: %d (%s)", rec.Code, rec.Body.String())
	}
	// An untrusted client cannot claim HTTPS.
	claimed := func(r *http.Request) { r.Header.Set("X-Forwarded-Proto", "https") }
	if rec := w.mcpPost(token, callListSpaces, public, claimed); rec.Code != http.StatusForbidden {
		t.Errorf("a claimed HTTPS: %d", rec.Code)
	}
	// A trusted proxy (loopback) that says HTTPS passes.
	proxied := func(r *http.Request) {
		r.Header.Set("X-Forwarded-For", "203.0.113.7")
		r.Header.Set("X-Forwarded-Proto", "https")
	}
	if rec := w.mcpPost(token, callListSpaces, proxied); rec.Code != http.StatusOK {
		t.Errorf("behind the proxy: %d (%s)", rec.Code, rec.Body.String())
	}
	w.h.AllowInsecureSignIn = true
	if rec := w.mcpPost(token, callListSpaces, public); rec.Code != http.StatusOK {
		t.Errorf("with allow_insecure_sign_in: %d (%s)", rec.Code, rec.Body.String())
	}
}

func TestMCP_TheAppsProtectionsApply(t *testing.T) {
	w := newMCPWorld(t)
	token := w.token(t, w.alice, nil).Token
	tests := []struct {
		name string
		body string
		edit func(*http.Request)
		code int
	}{
		{"an unknown host name", callListSpaces, func(r *http.Request) { r.Host = "evil.example.com" }, http.StatusMisdirectedRequest},
		{"a request from another site", callListSpaces, func(r *http.Request) { r.Header.Set("Sec-Fetch-Site", "cross-site") }, http.StatusForbidden},
		{"another origin", callListSpaces, func(r *http.Request) { r.Header.Set("Origin", "https://evil.example.com") }, http.StatusForbidden},
		{"a body over 1 MB", `{"x":"` + strings.Repeat("a", 1<<20) + `"}`, func(*http.Request) {}, http.StatusRequestEntityTooLarge},
		{"a batch", "[" + callListSpaces + "," + callListSpaces + "]", func(*http.Request) {}, http.StatusBadRequest},
		{"a batch after white space", " \n\t[" + callListSpaces + "]", func(*http.Request) {}, http.StatusBadRequest},
		{"an ordinary call", callListSpaces, func(*http.Request) {}, http.StatusOK},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rec := w.mcpPost(token, tt.body, tt.edit)
			if rec.Code != tt.code {
				t.Errorf("got %d (%s), want %d", rec.Code, rec.Body.String(), tt.code)
			}
			assertSecurityHeaders(t, rec)
		})
	}
	rec := w.mcpPost(token, `{"jsonrpc":"2.0","id":1,"method":"subscriptions/listen","params":{"notifications":{}}}`)
	if !strings.Contains(rec.Body.String(), `"error"`) {
		t.Errorf("subscriptions/listen: %d (%s), want an error", rec.Code, rec.Body.String())
	}
}

// A reverse proxy on the same machine forwards the public name to loopback:
// the library's own DNS rebinding check must not refuse it.
func TestMCP_AListedHostNameWorksOverLoopback(t *testing.T) {
	w := newMCPWorld(t)
	token := w.token(t, w.alice, nil).Token
	req, _ := http.NewRequest(http.MethodPost, w.url+"/mcp", strings.NewReader(callListSpaces))
	req.Host = listedName
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)
	if res.StatusCode != http.StatusOK {
		t.Errorf("got %d (%s)", res.StatusCode, body)
	}
}

func TestMCP_ATokenInAnAddressIsNotLogged(t *testing.T) {
	w := newMCPWorld(t)
	token := w.token(t, w.alice, nil).Token
	w.send(nil, http.MethodPost, "/mcp?token="+token, callListSpaces, func(r *http.Request) { r.Header.Set("User-Agent", token) })
	w.send(nil, http.MethodGet, "/mcp/"+token, nil)
	// The log holds the address as it was sent, percent-encoding included.
	secret := strings.TrimPrefix(token, "omt_")
	w.send(nil, http.MethodGet, "/mcp?token=omt%5F"+secret, nil)
	w.send(nil, http.MethodGet, "/mcp/omt%5f"+secret, nil)

	lines := w.access.String()
	if strings.Contains(lines, secret) || !strings.Contains(lines, "omt_[redacted]") {
		t.Errorf("request log:\n%s", lines)
	}
}

// inProcess is the API as a tool of this token calls it, whatever routes the
// real tools declare: the checks below are the ones every later tool relies on.
func (w *mcpWorld) inProcess(t *testing.T, token string) func(routes []string, method, path, body string) (int, string) {
	t.Helper()
	use, ok, err := db.FindAccessToken(w.h.DB, token, time.Now())
	if err != nil || !ok {
		t.Fatalf("find the token: %v %v", ok, err)
	}
	api := w.h.NewTokenAPI("/api")(use)
	return func(routes []string, method, path, body string) (int, string) {
		var raw []byte
		if body != "" {
			raw = []byte(body)
		}
		status, answer := api(context.Background(), mcpserver.From{Tool: "test", Routes: routes}, method, path, raw)
		return status, string(answer)
	}
}

func TestMCP_ARouteTheToolDidNotDeclareIsRefused(t *testing.T) {
	w := newMCPWorld(t)
	// alice is an admin: only the list of routes keeps her token from these.
	call := w.inProcess(t, w.token(t, w.alice, map[string]any{"level": "delete"}).Token)
	declared := []string{"GET /spaces"}
	if status, body := call(declared, http.MethodGet, "/spaces", ""); status != http.StatusOK {
		t.Fatalf("a declared route: %d (%s)", status, body)
	}
	before := dump(t, w.h.DB)
	for _, c := range []struct{ method, path, body string }{
		{http.MethodGet, "/accounts", ""},
		{http.MethodDelete, "/accounts/bob", ""},
		{http.MethodGet, "/account/tokens", ""},
		{http.MethodPost, "/spaces", `{"name":"Mine now"}`},
		{http.MethodPost, "/spaces/my-space/invites", ""},
		{http.MethodDelete, "/spaces/my-space", ""},
	} {
		if status, body := call(declared, c.method, c.path, c.body); status != http.StatusForbidden {
			t.Errorf("%s %s: %d (%s), want 403", c.method, c.path, status, body)
		}
	}
	if dump(t, w.h.DB) != before {
		t.Error("a refused route changed the database")
	}
}

func TestMCP_RowsAndSlugsOfAnUntickedSpaceAreNotThere(t *testing.T) {
	w := newMCPWorld(t)
	add := func(slug string) int {
		var made struct{ ID int }
		if err := json.Unmarshal(w.ok(t, w.alice, http.MethodPost, "/api/spaces/"+slug+"/equipments", map[string]any{"name": "Engine"}, http.StatusCreated), &made); err != nil {
			t.Fatal(err)
		}
		return made.ID
	}
	ticked, unticked := add("my-space"), add("alices-house")
	call := w.inProcess(t, w.token(t, w.alice, nil).Token)
	declared := []string{"GET /equipments/:id", "GET /spaces/:slug/equipments"}
	get := func(path string) (int, string) { return call(declared, http.MethodGet, path, "") }

	for _, path := range []string{fmt.Sprintf("/equipments/%d", ticked), "/spaces/my-space/equipments"} {
		if status, body := get(path); status != http.StatusOK || !strings.Contains(body, "Engine") {
			t.Errorf("%s: %d (%s)", path, status, body)
		}
	}
	// The same answer as for what does not exist.
	for path, missing := range map[string]string{
		fmt.Sprintf("/equipments/%d", unticked): "/equipments/999999",
		"/spaces/alices-house/equipments":       "/spaces/nowhere/equipments",
	} {
		status, body := get(path)
		wantStatus, want := get(missing)
		if status != http.StatusNotFound || status != wantStatus || body != want {
			t.Errorf("%s: %d (%s), want as %s: %d (%s)", path, status, body, missing, wantStatus, want)
		}
	}
}

func TestMCP_ARemovedMemberAndADeletedSpaceLeaveTheToken(t *testing.T) {
	w := newMCPWorld(t)
	invite := func() {
		var made struct{ Token string }
		json.Unmarshal(w.ok(t, w.bob, http.MethodPost, "/api/spaces/bobs-boat/invites", nil, http.StatusCreated), &made)
		w.ok(t, w.alice, http.MethodPost, "/api/invite/join", map[string]any{"token": made.Token}, http.StatusOK)
	}
	invite()
	session := w.connect(t, w.token(t, w.alice, map[string]any{"spaces": []string{"my-space", "bobs-boat", "alices-house"}}).Token)
	if got := listSpaces(t, session); len(got) != 3 {
		t.Fatalf("list_spaces = %v", got)
	}

	w.ok(t, w.bob, http.MethodDelete, "/api/spaces/bobs-boat/members/alice", nil, http.StatusNoContent)
	if got := listSpaces(t, session); !slices.Equal(got, []string{"alices-house", "my-space"}) {
		t.Errorf("once removed: %v", got)
	}
	invite()
	if got := listSpaces(t, session); !slices.Equal(got, []string{"alices-house", "my-space"}) {
		t.Errorf("once back: %v, want the token still without bobs-boat", got)
	}

	// The deleted space's id may be used again by the next space.
	w.ok(t, w.alice, http.MethodDelete, "/api/spaces/alices-house", nil, http.StatusNoContent)
	w.ok(t, w.alice, http.MethodPost, "/api/spaces", map[string]any{"name": "Alices house"}, http.StatusCreated)
	if got := listSpaces(t, session); !slices.Equal(got, []string{"my-space"}) {
		t.Errorf("once deleted and made again: %v", got)
	}

	w.ok(t, w.alice, http.MethodDelete, "/api/spaces/my-space", nil, http.StatusNoContent)
	if got := listSpaces(t, session); len(got) != 0 {
		t.Errorf("a token with no space: %v, want an empty list", got)
	}
}

func TestMCP_WhatEndsAllTheTokensOfAnAccount(t *testing.T) {
	const newPassword = "a new long password 42"
	link := func(t *testing.T, w *mcpWorld) string {
		var made struct{ Token string }
		json.Unmarshal(w.ok(t, w.alice, http.MethodPost, "/api/accounts/bob/password-link", nil, http.StatusOK), &made)
		return made.Token
	}
	tests := []struct {
		name string
		do   func(t *testing.T, w *mcpWorld)
	}{
		{"change password", func(t *testing.T, w *mcpWorld) {
			w.ok(t, w.bob, http.MethodPut, "/api/account/password", map[string]any{"current_password": mcpPassword, "new_password": newPassword}, http.StatusNoContent)
		}},
		{"an admin's reset", func(t *testing.T, w *mcpWorld) { link(t, w) }},
		{"reset-password on the server", func(t *testing.T, w *mcpWorld) {
			if _, _, _, err := db.ResetPassword(w.h.DB, "bob", time.Now()); err != nil {
				t.Fatal(err)
			}
		}},
		{"a set-password link", func(t *testing.T, w *mcpWorld) {
			// A link made before the token: only using it can end it.
			token := link(t, w)
			hash, _ := accounts.HashPassword(mcpPassword)
			w.h.DB.Exec(`UPDATE accounts SET password_hash = ? WHERE username = 'bob'`, hash)
			w.bob = w.signIn(t, "bob")
			made := w.token(t, w.bob, map[string]any{"spaces": []string{"bobs-boat"}})
			w.ok(t, nil, http.MethodPost, "/api/set-password", map[string]any{"token": token, "password": newPassword}, http.StatusNoContent)
			if rec := w.mcpPost(made.Token, callListSpaces); rec.Code != http.StatusUnauthorized {
				t.Errorf("token made before the link was used: %d", rec.Code)
			}
		}},
		{"account removal", func(t *testing.T, w *mcpWorld) {
			w.ok(t, w.bob, http.MethodDelete, "/api/spaces/bobs-boat", nil, http.StatusNoContent)
			w.ok(t, w.alice, http.MethodDelete, "/api/accounts/bob", nil, http.StatusNoContent)
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			w := newMCPWorld(t)
			bobs := w.token(t, w.bob, map[string]any{"spaces": []string{"bobs-boat"}}).Token
			alices := w.token(t, w.alice, nil).Token

			tt.do(t, w)

			if rec := w.mcpPost(bobs, callListSpaces); rec.Code != http.StatusUnauthorized {
				t.Errorf("bob's token: %d (%s), want 401", rec.Code, rec.Body.String())
			}
			if rec := w.mcpPost(alices, callListSpaces); rec.Code != http.StatusOK {
				t.Errorf("alice's token: %d (%s)", rec.Code, rec.Body.String())
			}
			var left int
			w.h.DB.QueryRow(`SELECT COUNT(*) FROM access_tokens t JOIN accounts a ON a.id = t.account_id WHERE a.username = 'bob'`).Scan(&left)
			if left != 0 {
				t.Errorf("%d tokens of bob left", left)
			}
		})
	}
}

func TestMCP_120RequestsAMinute(t *testing.T) {
	w := newMCPWorld(t)
	busy := w.token(t, w.alice, nil).Token
	other := w.token(t, w.alice, nil).Token
	start := time.Now()
	w.setClock(start)
	for i := range 120 {
		if rec := w.mcpPost(busy, callListSpaces); rec.Code != http.StatusOK {
			t.Fatalf("request %d: %d (%s)", i+1, rec.Code, rec.Body.String())
		}
	}
	w.setClock(start.Add(30 * time.Second))
	rec := w.mcpPost(busy, callListSpaces)
	if rec.Code != http.StatusTooManyRequests || rec.Header().Get("Retry-After") != "30" {
		t.Errorf("the 121st: %d, Retry-After %q", rec.Code, rec.Header().Get("Retry-After"))
	}
	if rec := w.mcpPost(other, callListSpaces); rec.Code != http.StatusOK {
		t.Errorf("another token: %d", rec.Code)
	}
	w.setClock(start.Add(61 * time.Second))
	if rec := w.mcpPost(busy, callListSpaces); rec.Code != http.StatusOK {
		t.Errorf("a minute later: %d", rec.Code)
	}
}

func TestMCP_TheLastUseIsADay_AndLastSeenStays(t *testing.T) {
	w := newMCPWorld(t)
	token := w.token(t, w.alice, map[string]any{"lifetime": "none"}).Token
	if _, err := w.h.DB.Exec(`UPDATE accounts SET last_seen_at = ? WHERE username = 'alice'`, time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC)); err != nil {
		t.Fatal(err)
	}
	if w.tokens(t, w.alice)[0].LastUsedOn != nil {
		t.Error("never used, yet it has a last use")
	}
	day := time.Now().AddDate(0, 0, 3).UTC()
	w.setClock(day)
	if rec := w.mcpPost(token, callListSpaces); rec.Code != http.StatusOK {
		t.Fatalf("%d (%s)", rec.Code, rec.Body.String())
	}
	var used string
	var seen time.Time
	w.h.DB.QueryRow(`SELECT last_used_on FROM access_tokens`).Scan(&used)
	w.h.DB.QueryRow(`SELECT last_seen_at FROM accounts WHERE username = 'alice'`).Scan(&seen)
	if used != day.Format("2006-01-02") {
		t.Errorf("last_used_on = %q, want %s", used, day.Format("2006-01-02"))
	}
	if seen.Year() != 2020 {
		t.Errorf("using a token set last seen to %v", seen)
	}
	raw := w.ok(t, w.alice, http.MethodGet, "/api/account/tokens", nil, http.StatusOK)
	if !strings.Contains(string(raw), `"last_used_on":"`+used+`"`) {
		t.Errorf("list = %s", raw)
	}
}

func TestMCP_TurnedOffAndWhatIsNotTheWebUI(t *testing.T) {
	w := newMCPWorld(t)
	token := w.token(t, w.alice, nil).Token
	for _, path := range []string{
		"/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp",
		"/.well-known/oauth-authorization-server", "/.well-known/openid-configuration",
		"/mcp/", "/mcp/.well-known/oauth-protected-resource", "/mcp/anything",
	} {
		for _, method := range []string{http.MethodGet, http.MethodPost} {
			rec := w.send(nil, method, path, nil)
			if rec.Code != http.StatusNotFound || strings.Contains(rec.Body.String(), "<!doctype") {
				t.Errorf("%s %s: %d (%s), want 404", method, path, rec.Code, rec.Body.String())
			}
		}
	}
	rec := w.send(nil, http.MethodGet, "/mcp", nil)
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("GET /mcp: %d (%s)", rec.Code, rec.Body.String())
	}
	rec = w.send(nil, http.MethodGet, "/mcp", nil, func(r *http.Request) { r.Header.Set("Authorization", "Bearer "+token) })
	if rec.Code != http.StatusMethodNotAllowed {
		t.Errorf("GET /mcp with a token: %d (%s)", rec.Code, rec.Body.String())
	}

	w.h.MCPDisabled = true
	if rec := w.mcpPost(token, callListSpaces); rec.Code != http.StatusNotFound {
		t.Errorf("turned off: %d (%s)", rec.Code, rec.Body.String())
	}
	// Tokens can still be seen and revoked.
	if rows := w.tokens(t, w.alice); len(rows) != 1 {
		t.Errorf("tokens = %v", rows)
	}
}

// Issue #371: Settings must be able to say that the operator turned MCP off.
func TestSession_SaysWhetherMCPIsOn(t *testing.T) {
	w := newMCPWorld(t)
	for _, c := range []struct {
		disabled bool
		want     string
	}{{false, `"mcp_enabled":true`}, {true, `"mcp_enabled":false`}} {
		w.h.MCPDisabled = c.disabled
		raw := w.ok(t, w.alice, http.MethodGet, "/api/session", nil, http.StatusOK)
		if !strings.Contains(string(raw), c.want) {
			t.Errorf("disabled=%v: session = %s, want %s", c.disabled, raw, c.want)
		}
	}
}

type args = map[string]any

// spaceRows are one row of each kind in a space, named after it.
type spaceRows struct{ group, equipment, task, job int }

// fillSpaces gives "my-space", "alices-house" and "bobs-boat" a group, an
// equipment in it, a task and a job, all named "... of <space>".
func (w *mcpWorld) fillSpaces(t *testing.T) map[string]spaceRows {
	t.Helper()
	filled := map[string]spaceRows{}
	for slug, who := range map[string]*http.Cookie{"my-space": w.alice, "alices-house": w.alice, "bobs-boat": w.bob} {
		var r spaceRows
		r.group = w.add(t, who, "/api/spaces/"+slug+"/groups", args{"name": "Group of " + slug})
		r.equipment = w.add(t, who, "/api/spaces/"+slug+"/equipments", args{"name": "Engine of " + slug, "group_id": r.group})
		r.task = w.add(t, who, "/api/spaces/"+slug+"/tasks", args{"name": "Service of " + slug, "equipment_id": r.equipment, "months_interval": 12})
		r.job = w.add(t, who, "/api/spaces/"+slug+"/interventions", args{"task_id": r.task, "equipment_id": r.equipment, "date": "2020-05-01", "comments": "Job of " + slug})
		filled[slug] = r
	}
	return filled
}

// add creates a row through the API and returns its id.
func (w *mcpWorld) add(t *testing.T, who *http.Cookie, path string, body args) int {
	t.Helper()
	var made struct{ ID int }
	if err := json.Unmarshal(w.ok(t, who, http.MethodPost, path, body, http.StatusCreated), &made); err != nil {
		t.Fatal(err)
	}
	return made.ID
}

// callTool is a call by the library's client: the answer's text, which holds
// the whole structured answer, and whether the tool refused.
func callTool(t *testing.T, session *mcp.ClientSession, name string, arguments args) (string, bool) {
	t.Helper()
	res, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: name, Arguments: arguments})
	if err != nil {
		t.Fatalf("%s %v: %v", name, arguments, err)
	}
	var text strings.Builder
	for _, c := range res.Content {
		if tc, ok := c.(*mcp.TextContent); ok {
			text.WriteString(tc.Text)
		}
	}
	return text.String(), res.IsError
}

// reachesOnlyItsSpace is the two-space case of a tool: own answers rows of
// "my-space" and of no other, and each foreign call, which names an existing
// row of a space the token does not reach, is refused word for word like
// missing, which names nothing.
func reachesOnlyItsSpace(t *testing.T, session *mcp.ClientSession, name string, own, missing args, foreign ...args) {
	t.Helper()
	text, refused := callTool(t, session, name, own)
	if refused || !strings.Contains(text, "of my-space") {
		t.Errorf("%s %v: refused=%v %s", name, own, refused, text)
	}
	for _, other := range []string{"alices-house", "bobs-boat"} {
		if strings.Contains(text, "of "+other) {
			t.Errorf("%s %v answers a row of %s: %s", name, own, other, text)
		}
	}
	want, refused := callTool(t, session, name, missing)
	if !refused || !strings.Contains(want, "not found") {
		t.Fatalf("%s %v: refused=%v %s", name, missing, refused, want)
	}
	for _, call := range foreign {
		if got, refused := callTool(t, session, name, call); !refused || got != want {
			t.Errorf("%s %v: refused=%v %q, want %q as for %v", name, call, refused, got, want, missing)
		}
	}
}
