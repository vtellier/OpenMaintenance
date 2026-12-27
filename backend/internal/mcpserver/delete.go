package mcpserver

// The tools that delete (doc/mcp.md, "Deleting"). Each asks the API's delete
// route, so what goes with a row is what goes in the app. Before that it reads
// the rows, to answer what was removed.

import (
	"context"
	"errors"
	"net/http"
)

type deleteGroupIn struct {
	ID int `json:"id" jsonschema:"the group's id, as list_groups gives it"`
}

type deletedGroup struct {
	Group               row   `json:"group" jsonschema:"the group as it was"`
	EquipmentsUngrouped []row `json:"equipments_ungrouped" jsonschema:"the equipments it held: kept, and now in no group"`
}

var deleteGroup = define(Delete, "delete_group",
	"Delete a group. Only the group goes: its equipments are kept, in no group, with their tasks, interventions and files. Tell the user and wait for their agreement first.",
	[]string{"GET /spaces", "GET /spaces/:slug/groups", "GET /spaces/:slug/equipments", "DELETE /groups/:id"},
	func(ctx context.Context, api call, in deleteGroupIn) (out deletedGroup, err error) {
		slug, group, err := findGroup(ctx, api, in.ID)
		if err != nil {
			return out, err
		}
		equipments, err := getRows(ctx, api, spacePath(slug, "/equipments"))
		if err != nil {
			return out, err
		}
		out = deletedGroup{Group: group, EquipmentsUngrouped: []row{}}
		for _, e := range equipments {
			if e["group_id"] == group["id"] {
				out.EquipmentsUngrouped = append(out.EquipmentsUngrouped, row{"id": e["id"], "name": e["name"]})
			}
		}
		return out, api(ctx, http.MethodDelete, idPath("groups", in.ID, ""), nil, nil)
	})

// findGroup is the group with this id among the spaces the token reaches, and
// its space's slug: the API has no route for one group.
func findGroup(ctx context.Context, api call, id int) (string, row, error) {
	spaces := []space{}
	if err := api(ctx, http.MethodGet, "/spaces", nil, &spaces); err != nil {
		return "", nil, err
	}
	for _, s := range spaces {
		groups, err := getRows(ctx, api, spacePath(s.Slug, "/groups"))
		if err != nil {
			return "", nil, err
		}
		for _, group := range groups {
			if group["id"] == float64(id) {
				return s.Slug, group, nil
			}
		}
	}
	return "", nil, errors.New("Group not found")
}

type deleteTaskIn struct {
	ID int `json:"id" jsonschema:"the task's id, as list_tasks or search gives it"`
}

type deletedTask struct {
	Task                 row `json:"task" jsonschema:"the task as it was"`
	InterventionsDeleted int `json:"interventions_deleted" jsonschema:"how many interventions logged for it went with it, with their photos"`
}

var deleteTask = define(Delete, "delete_task",
	"Delete a task for good. Its photos go with it, and every intervention logged for it, with their photos: the history of this work is lost. It cannot be undone. First tell the user the task and how many interventions go (list_interventions with task_id), and wait for their agreement.",
	[]string{"GET /tasks/:id", "GET /tasks/:task_id/interventions", "DELETE /tasks/:id"},
	func(ctx context.Context, api call, in deleteTaskIn) (out deletedTask, err error) {
		if out.Task, err = getRow(ctx, api, idPath("tasks", in.ID, "")); err != nil {
			return out, err
		}
		interventions, err := getRows(ctx, api, idPath("tasks", in.ID, "/interventions"))
		if err != nil {
			return out, err
		}
		out.InterventionsDeleted = len(interventions)
		return out, api(ctx, http.MethodDelete, idPath("tasks", in.ID, ""), nil, nil)
	})
