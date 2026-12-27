package mcpserver

// The read tools (doc/mcp.md, "Tools"). Each asks the API and answers its
// rows as they are, computed fields included: a tool only chooses among them.

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strconv"
)

// row is a row as the API answers it: a field the API adds reaches the agent
// without a change here.
type row = map[string]any

// spacePath is a path under a space. The slug is what the agent wrote, so it
// is escaped: it cannot name another route.
func spacePath(slug, rest string) string {
	return "/spaces/" + url.PathEscape(slug) + rest
}

// idPath is a path under the row with this id.
func idPath(collection string, id int, rest string) string {
	return "/" + collection + "/" + strconv.Itoa(id) + rest
}

// dated adds the user's own today to the path of a route that computes due
// fields.
func dated(path, today string) string {
	if today == "" {
		return path
	}
	return path + "?today=" + url.QueryEscape(today)
}

// getRows asks for a list of rows, without what points to a file.
func getRows(ctx context.Context, api call, path string) ([]row, error) {
	rows := []row{}
	if err := api(ctx, http.MethodGet, path, nil, &rows); err != nil {
		return nil, err
	}
	for _, r := range rows {
		withoutFiles(r)
	}
	return rows, nil
}

func getRow(ctx context.Context, api call, path string) (row, error) {
	r := row{}
	if err := api(ctx, http.MethodGet, path, nil, &r); err != nil {
		return nil, err
	}
	withoutFiles(r)
	return r, nil
}

// withoutFiles takes out the addresses of files: a token reads none, and they
// open only with a session.
func withoutFiles(r row) {
	delete(r, "photo")
	delete(r, "photo_url")
}

type spaceIn struct {
	Space string `json:"space" jsonschema:"the space's slug, as list_spaces gives it"`
}

type equipmentIn struct {
	ID    int    `json:"id" jsonschema:"the equipment's id, as list_equipments or search gives it"`
	Today string `json:"today,omitempty" jsonschema:"the user's own date (YYYY-MM-DD), from which due statuses count"`
}

type equipmentList struct {
	Equipments []row `json:"equipments"`
}

type equipmentAndTasks struct {
	Equipment row   `json:"equipment"`
	Tasks     []row `json:"tasks"`
}

type groupList struct {
	Groups []row `json:"groups"`
}

type tasksIn struct {
	Space       string `json:"space,omitempty" jsonschema:"the tasks of this space; give this or equipment_id"`
	EquipmentID *int   `json:"equipment_id,omitempty" jsonschema:"the tasks of this equipment; give this or space"`
	DueStatus   string `json:"due_status,omitempty" jsonschema:"keep only the tasks that are overdue, incomplete, due_soon or ok"`
	Today       string `json:"today,omitempty" jsonschema:"the user's own date (YYYY-MM-DD), from which due statuses count"`
}

type taskIn struct {
	ID    int    `json:"id" jsonschema:"the task's id, as list_tasks or search gives it"`
	Today string `json:"today,omitempty" jsonschema:"the user's own date (YYYY-MM-DD), from which the due status counts"`
}

type taskList struct {
	Tasks []row `json:"tasks"`
}

type oneTask struct {
	Task row `json:"task"`
}

var listEquipments = define(Read, "list_equipments",
	"List the equipments of a space. An equipment is a maintained thing, or a component of one (an engine, a winch), that tasks and interventions belong to. hours is its hour-meter reading, hours_total its running time across every hour-meter it had, missing what only the user can give. One with decommissioned_at is out of service.",
	[]string{"GET /spaces/:slug/equipments"},
	func(ctx context.Context, api call, in spaceIn) (equipmentList, error) {
		rows, err := getRows(ctx, api, spacePath(in.Space, "/equipments"))
		return equipmentList{rows}, err
	})

var getEquipment = define(Read, "get_equipment",
	"Get one equipment and its tasks. A task is a recurring maintenance checkpoint of the equipment, with its due status as the app computes it: overdue, incomplete (a value is missing, see missing), due_soon or ok.",
	[]string{"GET /equipments/:id", "GET /equipments/:equipment_id/tasks"},
	func(ctx context.Context, api call, in equipmentIn) (out equipmentAndTasks, err error) {
		if out.Equipment, err = getRow(ctx, api, idPath("equipments", in.ID, "")); err != nil {
			return out, err
		}
		out.Tasks, err = getRows(ctx, api, dated(idPath("equipments", in.ID, "/tasks"), in.Today))
		return out, err
	})

var listGroups = define(Read, "list_groups",
	"List the groups of a space. A group is a named set of equipments that organises them; an equipment's group_id names its group.",
	[]string{"GET /spaces/:slug/groups"},
	func(ctx context.Context, api call, in spaceIn) (groupList, error) {
		rows, err := getRows(ctx, api, spacePath(in.Space, "/groups"))
		return groupList{rows}, err
	})

var listTasks = define(Read, "list_tasks",
	"List the tasks of a space or of one equipment, with their due status as the app computes it: overdue, incomplete, due_soon or ok. The tasks of an out-of-service equipment have none, and a task with set_aside waits for something first.",
	[]string{"GET /spaces/:slug/tasks", "GET /equipments/:equipment_id/tasks"},
	func(ctx context.Context, api call, in tasksIn) (out taskList, err error) {
		switch in.DueStatus {
		case "", "overdue", "incomplete", "due_soon", "ok":
		default:
			return out, errors.New("due_status must be overdue, incomplete, due_soon or ok.")
		}
		var path string
		switch {
		case in.Space != "" && in.EquipmentID == nil:
			path = spacePath(in.Space, "/tasks")
		case in.Space == "" && in.EquipmentID != nil:
			path = idPath("equipments", *in.EquipmentID, "/tasks")
		default:
			return out, errors.New("Give either space or equipment_id.")
		}
		if out.Tasks, err = getRows(ctx, api, dated(path, in.Today)); err != nil {
			return out, err
		}
		if in.DueStatus != "" {
			out.Tasks = slices.DeleteFunc(out.Tasks, func(r row) bool { return r["due_status"] != in.DueStatus })
		}
		return out, nil
	})

var getTask = define(Read, "get_task",
	"Get one task: its intervals in months and hours or its expiry date, when it is next due and how much is left, and what is missing.",
	[]string{"GET /tasks/:id"},
	func(ctx context.Context, api call, in taskIn) (out oneTask, err error) {
		out.Task, err = getRow(ctx, api, dated(idPath("tasks", in.ID, ""), in.Today))
		return out, err
	})
