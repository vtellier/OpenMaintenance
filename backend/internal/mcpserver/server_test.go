package mcpserver

// The level check is shared by every tool: it is tested here with a tool of
// each level, whatever the real ones are (#370).

import (
	"context"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestLevelCheck_TheListAndEveryCallFollowTheLevel(t *testing.T) {
	ran := map[string]int{}
	fake := func(level Level, name string) tool {
		return define(level, name, "a test tool", nil, func(context.Context, call, struct{}) (struct{}, error) {
			ran[name]++
			return struct{}{}, nil
		})
	}
	list := []tool{fake(Read, "look"), fake(Change, "edit"), fake(Delete, "remove")}
	want := map[Level][]string{0: {}, Read: {"look"}, Change: {"edit", "look"}, Delete: {"edit", "look", "remove"}}

	for held, allowed := range want {
		session, closeAll := connect(t, held, list)
		res, err := session.ListTools(context.Background(), nil)
		if err != nil {
			t.Fatal(err)
		}
		got := []string{}
		for _, tool := range res.Tools {
			got = append(got, tool.Name)
		}
		if !slices.Equal(got, allowed) {
			t.Errorf("level %d lists %v, want %v", held, got, allowed)
		}
		for _, tool := range list {
			before := ran[tool.name]
			res, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: tool.name})
			if err != nil {
				t.Fatalf("level %d, %s: %v", held, tool.name, err)
			}
			may := slices.Contains(allowed, tool.name)
			if res.IsError == may || (ran[tool.name] > before) != may {
				t.Errorf("level %d calling %s: refused=%v ran=%v, want allowed=%v", held, tool.name, res.IsError, ran[tool.name] > before, may)
			}
		}
		closeAll()
	}
}

// connect is the library's client on a server of these tools, for a token of
// the level held.
func connect(t *testing.T, held Level, list []tool) (*mcp.ClientSession, func()) {
	t.Helper()
	h := handler("test", list)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h.ServeHTTP(w, r.WithContext(WithCaller(r.Context(), Caller{Level: held})))
	}))
	client := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil)
	session, err := client.Connect(context.Background(), &mcp.StreamableClientTransport{Endpoint: srv.URL, DisableStandaloneSSE: true, MaxRetries: -1}, nil)
	if err != nil {
		t.Fatal(err)
	}
	return session, func() { session.Close(); srv.Close() }
}

// A tool is refused unless the check knows that the token may use it: one with
// no level, and one added under a name the list does not know.
func TestLevelCheck_RefusesByDefault(t *testing.T) {
	ran := 0
	run := func(context.Context, call, struct{}) (struct{}, error) { ran++; return struct{}{}, nil }
	unset := define(0, "unset", "a test tool", nil, run)
	aside := define(Read, "aside", "a test tool", nil, run)
	aside.name = "listed" // the server registers "aside"

	for _, held := range []Level{0, Read, Change, Delete} {
		session, closeAll := connect(t, held, []tool{unset, aside})
		res, err := session.ListTools(context.Background(), nil)
		if err != nil {
			t.Fatal(err)
		}
		if len(res.Tools) != 0 {
			t.Errorf("level %d lists %v", held, res.Tools[0].Name)
		}
		for _, name := range []string{"unset", "aside", "no_such_tool"} {
			res, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: name})
			if err == nil && !res.IsError {
				t.Errorf("level %d calls %s", held, name)
			}
		}
		closeAll()
	}
	if ran != 0 {
		t.Errorf("%d calls ran", ran)
	}
}

// An answer a tool cannot read is an internal error: nothing of it is told.
func TestTool_AnUnreadableAnswerStaysGeneric(t *testing.T) {
	api := func(context.Context, []string, string, string, []byte) (int, []byte) {
		return http.StatusOK, []byte(`not json`)
	}
	var out struct{}
	if err := ask(context.Background(), api, nil, http.MethodGet, "/spaces", nil, &out); err == nil || err.Error() != "internal error" {
		t.Errorf("got %v, want internal error", err)
	}
}
