package mcpserver

// The read tools (doc/mcp.md, "Tools"). Each asks the API and answers its
// rows as they are, computed fields included: a tool only chooses among them.

import (
	"context"
	"net/http"
	"net/url"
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
