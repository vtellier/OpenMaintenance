package mcpserver

// The tools that change (doc/mcp.md, "Changing"). Like the read tools, each
// asks the API, so its rules are the API's. The log line of a change is
// written by the API's side, for every write a tool makes.

import (
	"context"
	"net/http"
)

type newTask struct {
	Name              string `json:"name,omitempty" jsonschema:"required: what is done, such as Replace the impeller"`
	Description       string `json:"description,omitempty" jsonschema:"details, such as the page of the manual"`
	Kind              string `json:"kind,omitempty" jsonschema:"interval (the default) or expiry, for a part with a printed expiry date"`
	MonthsInterval    *int   `json:"months_interval,omitempty" jsonschema:"due again after this many whole months; an interval task needs this, hours_interval or both"`
	HoursInterval     *int   `json:"hours_interval,omitempty" jsonschema:"due again after this many whole hours of the hour-meter; only on an equipment with tracks_hours"`
	CurrentExpiryDate string `json:"current_expiry_date,omitempty" jsonschema:"expiry tasks only: the expiry date (YYYY-MM-DD) of the part fitted now; leave it out when the user has not given it"`
}

type createTasksIn struct {
	EquipmentID         int       `json:"equipment_id" jsonschema:"the equipment the tasks belong to"`
	Tasks               []newTask `json:"tasks" jsonschema:"1 to 100 tasks"`
	AllowDuplicateNames bool      `json:"allow_duplicate_names,omitempty" jsonschema:"true only when the user wants two tasks of the equipment to have the same name"`
	Today               string    `json:"today,omitempty" jsonschema:"the user's own current date (YYYY-MM-DD), for their timezone"`
}

// batchTask is a task as the API's batch takes it.
type batchTask struct {
	EquipmentID int `json:"equipment_id"`
	newTask
}

var createTasks = define(Change, "create_tasks",
	"Create the tasks of an equipment, all or none, such as the maintenance program of its manual. First read the tasks it already has (get_equipment), show the user the ones you would create and wait for their agreement. A refusal lists every task at fault. A name that a task of the equipment already has is refused, so a repeated call creates nothing twice. An hours_interval needs an equipment with tracks_hours: ask the user before turning it on with update_equipment.",
	[]string{"GET /equipments/:id", "POST /spaces/:slug/tasks/batch"},
	func(ctx context.Context, api call, in createTasksIn) (out taskList, err error) {
		equipment, err := getRow(ctx, api, idPath("equipments", in.EquipmentID, ""))
		if err != nil {
			return out, err
		}
		slug, _ := equipment["space"].(string)
		body := struct {
			Tasks                []batchTask `json:"tasks"`
			RefuseDuplicateNames bool        `json:"refuse_duplicate_names"`
		}{Tasks: []batchTask{}, RefuseDuplicateNames: !in.AllowDuplicateNames}
		for _, task := range in.Tasks {
			body.Tasks = append(body.Tasks, batchTask{in.EquipmentID, task})
		}
		if err := api(ctx, http.MethodPost, dated(spacePath(slug, "/tasks/batch"), in.Today), body, &out); err != nil {
			return out, err
		}
		for _, r := range out.Tasks {
			withoutFiles(r)
		}
		return out, nil
	})
