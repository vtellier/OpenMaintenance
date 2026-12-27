package mcpserver

// The read tools (doc/mcp.md, "Tools"). Each asks the API and answers its
// rows as they are, computed fields included: a tool only chooses among them.

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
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
	Today string `json:"today,omitempty" jsonschema:"the user's own current date (YYYY-MM-DD), for their timezone; a date more than one day from the server's is ignored, so it cannot ask about a future day: compare next_due_date instead"`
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
	Today       string `json:"today,omitempty" jsonschema:"the user's own current date (YYYY-MM-DD), for their timezone; a date more than one day from the server's is ignored, so it cannot ask about a future day: compare next_due_date instead"`
}

type taskIn struct {
	ID    int    `json:"id" jsonschema:"the task's id, as list_tasks or search gives it"`
	Today string `json:"today,omitempty" jsonschema:"the user's own current date (YYYY-MM-DD), for their timezone; a date more than one day from the server's is ignored, so it cannot ask about a future day: compare next_due_date instead"`
}

type taskList struct {
	Tasks []row `json:"tasks"`
}

type oneTask struct {
	Task row `json:"task"`
}

type interventionsIn struct {
	Space       string `json:"space,omitempty" jsonschema:"the interventions of this space; give one of space, equipment_id and task_id"`
	EquipmentID *int   `json:"equipment_id,omitempty" jsonschema:"the interventions of this equipment"`
	TaskID      *int   `json:"task_id,omitempty" jsonschema:"the interventions of this task"`
	Limit       *int   `json:"limit,omitempty" jsonschema:"how many to answer, from 1 to 200; 50 by default"`
	Cursor      string `json:"cursor,omitempty" jsonschema:"the next_cursor of the answer before, to get the next ones of the same list"`
}

type interventionList struct {
	Interventions []row  `json:"interventions"`
	Total         int    `json:"total" jsonschema:"how many the whole list holds"`
	More          bool   `json:"more" jsonschema:"true when older ones are left: this is not the whole list"`
	NextCursor    string `json:"next_cursor,omitempty"`
}

type searchIn struct {
	Space string `json:"space" jsonschema:"the space's slug, as list_spaces gives it"`
	Query string `json:"query" jsonschema:"the words to find, 2 to 100 characters"`
	Today string `json:"today,omitempty" jsonschema:"the user's own current date (YYYY-MM-DD), for their timezone; a date more than one day from the server's is ignored, so it cannot ask about a future day: compare next_due_date instead"`
}

// searchSection is one section of the API's search: its first rows, and how
// many it holds.
type searchSection struct {
	Total int   `json:"total" jsonschema:"how many rows match; more than items means the section is cut"`
	Items []row `json:"items"`
}

// searchResults is the API's search without its documents section.
type searchResults struct {
	Tasks         searchSection `json:"tasks"`
	Equipments    searchSection `json:"equipments"`
	Interventions searchSection `json:"interventions"`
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

var listInterventions = define(Read, "list_interventions",
	"List the interventions of a space, an equipment or a task, newest first. An intervention is a recorded maintenance action, for a task (task_id) or a one-off (exceptional_label). When more is true there are older ones: call again with cursor set to next_cursor.",
	[]string{"GET /spaces/:slug/interventions", "GET /equipments/:id", "GET /tasks/:task_id/interventions"},
	func(ctx context.Context, api call, in interventionsIn) (out interventionList, err error) {
		limit := interventionsByDefault
		if in.Limit != nil {
			limit = *in.Limit
		}
		if limit < 1 || limit > interventionsAtMost {
			return out, fmt.Errorf("limit must be from 1 to %d.", interventionsAtMost)
		}
		var after row
		if in.Cursor != "" {
			if after, err = parseCursor(in.Cursor); err != nil {
				return out, err
			}
		}
		rows, err := interventionsOf(ctx, api, in)
		if err != nil {
			return out, err
		}
		slices.SortFunc(rows, newestFirst)
		out.Total = len(rows)
		if after != nil {
			i, found := slices.BinarySearchFunc(rows, after, newestFirst)
			if found {
				i++
			}
			rows = rows[i:]
		}
		if len(rows) > limit {
			rows = rows[:limit]
			out.More, out.NextCursor = true, cursorOf(rows[limit-1])
		}
		out.Interventions = rows
		return out, nil
	})

// The pages of list_interventions (doc/mcp.md, "Tools").
const (
	interventionsByDefault = 50
	interventionsAtMost    = 200
)

// interventionsOf is the whole list the arguments name. The API has no list
// of an equipment's interventions: they are those of its space that name it.
func interventionsOf(ctx context.Context, api call, in interventionsIn) ([]row, error) {
	switch {
	case in.Space != "" && in.EquipmentID == nil && in.TaskID == nil:
		return getRows(ctx, api, spacePath(in.Space, "/interventions"))
	case in.Space == "" && in.EquipmentID != nil && in.TaskID == nil:
		equipment, err := getRow(ctx, api, idPath("equipments", *in.EquipmentID, ""))
		if err != nil {
			return nil, err
		}
		slug, _ := equipment["space"].(string)
		rows, err := getRows(ctx, api, spacePath(slug, "/interventions"))
		return slices.DeleteFunc(rows, func(r row) bool { return r["equipment_id"] != equipment["id"] }), err
	case in.Space == "" && in.EquipmentID == nil && in.TaskID != nil:
		return getRows(ctx, api, idPath("tasks", *in.TaskID, "/interventions"))
	}
	return nil, errors.New("Give one of space, equipment_id or task_id.")
}

// newestFirst orders interventions by date, then by id, the highest first.
func newestFirst(a, b row) int {
	dateA, _ := a["date"].(string)
	dateB, _ := b["date"].(string)
	idA, _ := a["id"].(float64)
	idB, _ := b["id"].(float64)
	return cmp.Or(cmp.Compare(dateB, dateA), cmp.Compare(idB, idA))
}

// cursorOf marks the place of a row in the list: the next page starts after
// it, whatever was logged or deleted since.
func cursorOf(r row) string {
	id, _ := r["id"].(float64)
	return fmt.Sprintf("%v:%d", r["date"], int(id))
}

func parseCursor(cursor string) (row, error) {
	date, number, _ := strings.Cut(cursor, ":")
	id, err := strconv.Atoi(number)
	if err != nil || date == "" {
		return nil, errors.New("cursor must be a next_cursor that list_interventions gave.")
	}
	return row{"date": date, "id": float64(id)}, nil
}

var search = define(Read, "search",
	"Find the tasks, equipments and interventions of a space by words, to get their ids. Every word must appear in a row, capitals and accents aside. Each section holds its first 20 rows and the total of those that match: add words to narrow it.",
	[]string{"GET /spaces/:slug/search"},
	func(ctx context.Context, api call, in searchIn) (out searchResults, err error) {
		query := url.Values{"q": {in.Query}}
		if in.Today != "" {
			query.Set("today", in.Today)
		}
		if err = api(ctx, http.MethodGet, spacePath(in.Space, "/search?"+query.Encode()), nil, &out); err != nil {
			return out, err
		}
		for _, section := range []searchSection{out.Tasks, out.Equipments, out.Interventions} {
			for _, r := range section.Items {
				withoutFiles(r)
			}
		}
		return out, nil
	})
