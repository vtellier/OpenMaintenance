package mcpserver

// The tools that delete (doc/mcp.md, "Deleting"). Each asks the API's delete
// route, so what goes with a row is what goes in the app. Before that it reads
// the rows, to answer what was removed.

import (
	"context"
	"errors"
	"fmt"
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
	Task                 row    `json:"task" jsonschema:"the task as it was"`
	InterventionsDeleted int    `json:"interventions_deleted" jsonschema:"how many interventions logged for it went with it, with their photos"`
	Warning              string `json:"warning,omitempty" jsonschema:"something to tell the user"`
}

var deleteTask = define(Delete, "delete_task",
	"Delete a task for good. Its photos go with it, and every intervention logged for it, with their photos: the history of this work is lost. It cannot be undone. First tell the user the task and how many interventions go (list_interventions with task_id), and wait for their agreement. When the answer has a warning, tell the user.",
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
		answer := row{}
		if err := api(ctx, http.MethodDelete, idPath("tasks", in.ID, "?report_reading_in_doubt=true"), nil, &answer); err != nil {
			return out, err
		}
		out.Warning = readingWarning(answer, "reading_in_doubt", readingInDoubt)
		return out, nil
	})

type deleteEquipmentIn struct {
	ID   int    `json:"id" jsonschema:"the equipment's id, as list_equipments or search gives it"`
	Name string `json:"name" jsonschema:"the equipment's exact name, capitals and spaces included, as the user knows it"`
}

type deletedEquipment struct {
	Equipment            row `json:"equipment" jsonschema:"the equipment as it was; its documents and photos went with it, and those of its tasks and interventions"`
	TasksDeleted         int `json:"tasks_deleted" jsonschema:"how many of its tasks went with it"`
	InterventionsDeleted int `json:"interventions_deleted" jsonschema:"how many of its interventions went with it"`
}

var deleteEquipment = define(Delete, "delete_equipment",
	"Delete an equipment for good. Everything it has goes with it: its tasks, its interventions (the whole history), its documents and its photos; its group stays. It cannot be undone. First tell the user what goes and wait for their agreement. name is its exact name, beside id: another one is refused. To keep the history of an equipment that is no longer used, do not delete it: set its decommissioned_at with update_equipment.",
	[]string{"GET /equipments/:id", "GET /equipments/:equipment_id/tasks", "GET /spaces/:slug/interventions", "DELETE /equipments/:id"},
	func(ctx context.Context, api call, in deleteEquipmentIn) (out deletedEquipment, err error) {
		if out.Equipment, err = getRow(ctx, api, idPath("equipments", in.ID, "")); err != nil {
			return out, err
		}
		// The one rule of a deletion that is the tool's: a wrong id must not
		// destroy another equipment's history. An id is never used twice, so
		// the row checked here is the row deleted.
		if out.Equipment["name"] != in.Name {
			return out, fmt.Errorf("That is not the name of equipment %d: nothing was deleted. Read it with get_equipment, and check with the user that it is the one they mean.", in.ID)
		}
		tasks, err := getRows(ctx, api, idPath("equipments", in.ID, "/tasks"))
		if err != nil {
			return out, err
		}
		interventions, err := interventionsOf(ctx, api, interventionsIn{EquipmentID: &in.ID})
		if err != nil {
			return out, err
		}
		out.TasksDeleted, out.InterventionsDeleted = len(tasks), len(interventions)
		return out, api(ctx, http.MethodDelete, idPath("equipments", in.ID, ""), nil, nil)
	})

type deleteInterventionIn struct {
	ID int `json:"id" jsonschema:"the intervention's id, as list_interventions or search gives it"`
}

type deletedIntervention struct {
	Intervention row    `json:"intervention" jsonschema:"the intervention as it was; its photos went with it"`
	Warning      string `json:"warning,omitempty" jsonschema:"something to tell the user"`
}

var deleteIntervention = define(Delete, "delete_intervention",
	"Delete an intervention for good, with its photos. It cannot be undone. The due dates of its task are computed again from what is left, and the hour-meter reading is never lowered. First tell the user which work it records and wait for their agreement. An hour-meter replacement cannot be deleted by an agent. When the answer has a warning, tell the user.",
	[]string{"GET /interventions/:id", "DELETE /interventions/:id"},
	func(ctx context.Context, api call, in deleteInterventionIn) (out deletedIntervention, err error) {
		if out.Intervention, err = getRow(ctx, api, idPath("interventions", in.ID, "")); err != nil {
			return out, err
		}
		// An intervention is a replacement for its whole life, so this still
		// holds when it is deleted.
		if out.Intervention["meter_start"] != nil {
			return out, errors.New("an hour-meter replacement is deleted in the app, not by an agent. Nothing was deleted.")
		}
		answer := row{}
		if err := api(ctx, http.MethodDelete, idPath("interventions", in.ID, "?report_reading_in_doubt=true"), nil, &answer); err != nil {
			return out, err
		}
		out.Warning = readingWarning(answer, "reading_in_doubt", readingInDoubt)
		return out, nil
	})
