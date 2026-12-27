package mcpserver

// The tools that change (doc/mcp.md, "Changing"). Like the read tools, each
// asks the API, so its rules are the API's. The log line of a change is
// written by the API's side, for every write a tool makes.

import (
	"context"
	"errors"
	"maps"
	"net/http"
)

// equipmentFields are what creating and updating an equipment both take.
type equipmentFields struct {
	Description      *string  `json:"description,omitempty" jsonschema:"free text"`
	CommissionedAt   *string  `json:"commissioned_at,omitempty" jsonschema:"the date it was put into service (YYYY-MM-DD), only when the user gives it"`
	DecommissionedAt *string  `json:"decommissioned_at,omitempty" jsonschema:"the date it left service (YYYY-MM-DD); its tasks are then never due"`
	Icon             *string  `json:"icon,omitempty" jsonschema:"one emoji"`
	GroupID          *int     `json:"group_id,omitempty" jsonschema:"a group of the same space, as list_groups gives it"`
	TracksHours      *bool    `json:"tracks_hours,omitempty" jsonschema:"whether it has an hour-meter; ask the user before turning it on"`
	Hours            *float64 `json:"hours,omitempty" jsonschema:"the first reading of the hour-meter, only when it is turned on and only as the user gives it; never invent one"`
}

type createEquipmentIn struct {
	Space string `json:"space" jsonschema:"the space's slug, as list_spaces gives it"`
	Name  string `json:"name"`
	equipmentFields
}

type updateEquipmentIn struct {
	ID   int     `json:"id" jsonschema:"the equipment's id"`
	Name *string `json:"name,omitempty"`
	equipmentFields
}

type oneEquipment struct {
	Equipment row `json:"equipment"`
}

var createEquipment = define(Change, "create_equipment",
	"Create an equipment in a space: a maintained thing, or a component of one, that tasks belong to. First check with list_equipments that it is not there already, and ask the user to agree.",
	[]string{"POST /spaces/:slug/equipments"},
	func(ctx context.Context, api call, in createEquipmentIn) (out oneEquipment, err error) {
		if in.Hours != nil && (in.TracksHours == nil || !*in.TracksHours) {
			return out, errors.New("hours is the first reading of an hour-meter: send tracks_hours true with it, or no hours. Nothing was stored.")
		}
		fields, err := sent(ctx)
		if err != nil {
			return out, err
		}
		delete(fields, "space")
		return writeEquipment(ctx, api, http.MethodPost, spacePath(in.Space, "/equipments"), fields)
	})

var updateEquipment = define(Change, "update_equipment",
	"Change fields of an equipment; those you do not send are kept. Send \"\" to clear a text, a date or the icon, and null to take it out of its group. To turn its hour-meter on, ask the user first, then send tracks_hours true, with hours if the user gives the reading.",
	[]string{"GET /equipments/:id", "PUT /equipments/:id"},
	func(ctx context.Context, api call, in updateEquipmentIn) (out oneEquipment, err error) {
		changes, err := sent(ctx)
		if err != nil {
			return out, err
		}
		delete(changes, "id")
		// An empty reading or switch is no value: it changes nothing.
		for _, field := range []string{"hours", "tracks_hours"} {
			if changes[field] == nil {
				delete(changes, field)
			}
		}
		current, err := getRow(ctx, api, idPath("equipments", in.ID, ""))
		if err != nil {
			return out, err
		}
		turnedOn := current["tracks_hours"] == false && changes["tracks_hours"] == true
		if _, reading := changes["hours"]; reading && !turnedOn {
			return out, errors.New("hours is only the first reading of an hour-meter being turned on: nothing was changed. The user updates or corrects a reading in the app.")
		}
		// The reading kept from an earlier tracking is not sent back: the API
		// would take it as a new one, and date it today.
		delete(current, "hours")
		return writeEquipment(ctx, api, http.MethodPut, idPath("equipments", in.ID, ""), patched(current, changes))
	})

// writeEquipment sends an equipment to the API and answers the one stored.
func writeEquipment(ctx context.Context, api call, method, path string, body row) (out oneEquipment, err error) {
	if err = api(ctx, method, path, body, &out.Equipment); err == nil {
		withoutFiles(out.Equipment)
	}
	return out, err
}

// patched is the current row with the fields a call changes, for the API's
// updates, which replace the whole row.
func patched(current, changes row) row {
	whole := maps.Clone(current)
	maps.Copy(whole, changes)
	return whole
}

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
