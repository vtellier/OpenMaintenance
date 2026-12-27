package mcpserver

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// tools are every tool there is. Add one with define, and its level case and
// two-space case to backend/mcp_test.go; one that changes also needs its log
// case, in backend/mcp_change_test.go.
var tools = []tool{listSpaces, listEquipments, getEquipment, listGroups, listTasks, getTask, listInterventions, search, createTasks}

// tool is one tool: its name, the level it takes, the API routes it may call,
// and how to add it to the server of a caller.
type tool struct {
	name   string
	level  Level
	routes []string
	add    func(*mcp.Server, Caller)
}

// call asks the API for one of the tool's routes, sending in as JSON (nil
// sends no body) and reading the answer into out. A refusal is an error with
// the API's own reason.
type call func(ctx context.Context, method, path string, in, out any) error

// define makes a tool from its level, the API routes it may call and what it
// does with them. The level gives the annotations. The protocol's "tool error"
// is what run returns as an error.
func define[In, Out any](level Level, name, description string, routes []string, run func(context.Context, call, In) (Out, error)) tool {
	closed := false
	destructive := level == Delete
	def := &mcp.Tool{
		Name:        name,
		Description: description,
		Annotations: &mcp.ToolAnnotations{ReadOnlyHint: level == Read, DestructiveHint: &destructive, OpenWorldHint: &closed},
	}
	return tool{name: name, level: level, routes: routes, add: func(s *mcp.Server, caller Caller) {
		api := func(ctx context.Context, method, path string, in, out any) error {
			return ask(ctx, caller.API, From{name, routes}, method, path, in, out)
		}
		t := *def // the library fills in the schemas of the one it is given
		mcp.AddTool(s, &t, func(ctx context.Context, _ *mcp.CallToolRequest, in In) (res *mcp.CallToolResult, out Out, err error) {
			// The library runs a tool outside the server's recover.
			defer func() {
				if p := recover(); p != nil {
					log.Printf("mcp: tool %s: panic: %v", name, p)
					err = errors.New("internal error")
				}
			}()
			out, err = run(ctx, api, in)
			return nil, out, err
		})
	}}
}

func ask(ctx context.Context, api API, from From, method, path string, in, out any) error {
	var body []byte
	if in != nil {
		var err error
		if body, err = json.Marshal(in); err != nil {
			return err
		}
	}
	status, answer := api(ctx, from, method, path, body)
	if status >= http.StatusBadRequest {
		// The handlers give their reason as error; the router, which refuses
		// a parameter it cannot read, as message.
		var refusal struct {
			Error   string `json:"error"`
			Message string `json:"message"`
			// The tasks at fault of a list that is refused.
			Refusals []struct {
				Index int    `json:"index"`
				Error string `json:"error"`
			} `json:"refusals"`
		}
		if json.Unmarshal(answer, &refusal) == nil {
			if reason := cmp.Or(refusal.Error, refusal.Message); reason != "" {
				for _, r := range refusal.Refusals {
					reason += fmt.Sprintf("\ntasks[%d]: %s", r.Index, r.Error)
				}
				return errors.New(reason)
			}
		}
		return errors.New(http.StatusText(status))
	}
	if out == nil {
		return nil
	}
	if err := json.Unmarshal(answer, out); err != nil {
		log.Printf("mcp: %s %q: unreadable answer: %v", method, path, err)
		return errors.New("internal error")
	}
	return nil
}

type space struct {
	Slug string `json:"slug" jsonschema:"names the space in other tools"`
	Name string `json:"name"`
}

type spaceList struct {
	Spaces []space `json:"spaces"`
}

var listSpaces = define(Read, "list_spaces",
	"List the spaces this access token reaches, by name. A space holds the equipments that some people share, such as a boat or a house.",
	[]string{"GET /spaces"},
	func(ctx context.Context, api call, _ struct{}) (spaceList, error) {
		out := spaceList{Spaces: []space{}}
		err := api(ctx, http.MethodGet, "/spaces", nil, &out.Spaces)
		return out, err
	})
