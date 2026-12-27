package mcpserver

// Which routes a tool may declare. A token never gives access to accounts,
// members, invites, passwords, other tokens or the instance, whatever the
// account is (#369).

import (
	"context"
	"slices"
	"strings"
	"testing"
)

// dataRoutes are the routes a tool may declare, as the router names them. A
// ticket that needs another one adds it here: only the data of a space.
var dataRoutes = []string{
	"GET /spaces",
	"GET /spaces/:slug/equipments", "POST /spaces/:slug/equipments",
	"GET /equipments/:id", "PUT /equipments/:id", "PATCH /equipments/:id", "DELETE /equipments/:id",
	"PUT /equipments/:id/hours", "PUT /equipments/:id/hours/correction",
	"GET /spaces/:slug/groups", "POST /spaces/:slug/groups",
	"PUT /groups/:id", "PATCH /groups/:id", "DELETE /groups/:id",
	"GET /equipments/:equipment_id/tasks",
	"GET /spaces/:slug/tasks", "POST /spaces/:slug/tasks",
	"POST /spaces/:slug/tasks/batch",
	"GET /spaces/:slug/search",
	"GET /tasks/:id", "PUT /tasks/:id", "PATCH /tasks/:id", "DELETE /tasks/:id",
	"PUT /tasks/:id/set-aside", "DELETE /tasks/:id/set-aside",
	"GET /tasks/:task_id/interventions",
	"GET /spaces/:slug/interventions",
	"POST /spaces/:slug/interventions/batch", "POST /spaces/:slug/interventions/undo",
	"GET /interventions/:id", "PUT /interventions/:id", "PATCH /interventions/:id", "DELETE /interventions/:id",
}

// routeProblems is what is wrong with the routes the tools declare.
func routeProblems(list []tool) []string {
	problems := []string{}
	for _, t := range list {
		for _, route := range t.routes {
			switch {
			case !slices.Contains(dataRoutes, route):
				problems = append(problems, t.name+": "+route+" is not a data route")
			case t.level == Read && !strings.HasPrefix(route, "GET "):
				problems = append(problems, t.name+": a read tool declares "+route)
			case t.level < Delete && strings.HasPrefix(route, "DELETE "):
				problems = append(problems, t.name+": "+route+" takes the delete level")
			}
		}
	}
	return problems
}

func TestTools_DeclareOnlyTheRoutesTheirLevelAllows(t *testing.T) {
	for _, problem := range routeProblems(tools) {
		t.Error(problem)
	}

	fake := func(level Level, route string) tool {
		return define(level, "fake", "a test tool", []string{route}, func(context.Context, call, struct{}) (struct{}, error) {
			return struct{}{}, nil
		})
	}
	for _, bad := range []tool{
		fake(Delete, "GET /accounts"),
		fake(Delete, "DELETE /accounts/:username"),
		fake(Delete, "DELETE /spaces/:slug"),
		fake(Delete, "POST /spaces/:slug/invites"),
		fake(Delete, "GET /account/tokens"),
		fake(Read, "PUT /equipments/:id"),
		fake(Change, "DELETE /equipments/:id"),
	} {
		if len(routeProblems([]tool{bad})) == 0 {
			t.Errorf("level %d declaring %v passes", bad.level, bad.routes)
		}
	}
}
