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
		h := handler("test", list)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			h.ServeHTTP(w, r.WithContext(WithCaller(r.Context(), Caller{Level: held})))
		}))
		client := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil)
		session, err := client.Connect(context.Background(), &mcp.StreamableClientTransport{Endpoint: srv.URL, DisableStandaloneSSE: true, MaxRetries: -1}, nil)
		if err != nil {
			t.Fatal(err)
		}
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
		session.Close()
		srv.Close()
	}
}
