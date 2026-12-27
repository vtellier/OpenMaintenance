package mcpserver

// The tools that change (doc/mcp.md, "Changing"). Like the read tools, each
// asks the API, so its rules are the API's. The log line of a change is
// written by the API's side, for every write a tool makes.

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
)

// equipmentFields are what creating and updating an equipment both take.
type equipmentFields struct {
	Description      *string  `json:"description,omitempty" jsonschema:"free text"`
	CommissionedAt   *string  `json:"commissioned_at,omitempty" jsonschema:"the date it was put into service (YYYY-MM-DD), only when the user gives it"`
	DecommissionedAt *string  `json:"decommissioned_at,omitempty" jsonschema:"the date it left service (YYYY-MM-DD); its tasks are then never due"`
	Icon             *string  `json:"icon,omitempty" jsonschema:"one emoji"`
	GroupID          *int     `json:"group_id,omitempty" jsonschema:"a group of the same space, as list_groups gives it"`
	TracksHours      *bool    `json:"tracks_hours,omitempty" jsonschema:"whether it has an hour-meter; ask the user before turning it on or off. Off, the hours intervals of its tasks stop counting; the reading is kept"`
	Hours            *float64 `json:"hours,omitempty" jsonschema:"the first reading of the hour-meter, only when it is turned on and only as the user gives it; never invent one. A later one is sent with update_equipment_hours"`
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
	"Change fields of an equipment; those you do not send are kept. Send \"\" to clear a text, a date or the icon, and null to take it out of its group. A reading of an hour-meter already on is sent with update_equipment_hours, not here. To turn its hour-meter on, ask the user first, then send tracks_hours true, with hours if the user gives the reading. Turning it off (tracks_hours false) stops the hours intervals of its tasks from counting until it is turned on again; the reading is kept. Before that, read its tasks with get_equipment, tell the user which have an hours_interval and wait for their agreement.",
	[]string{"PATCH /equipments/:id"},
	func(ctx context.Context, api call, in updateEquipmentIn) (out oneEquipment, err error) {
		changes, err := sent(ctx)
		if err != nil {
			return out, err
		}
		delete(changes, "id")
		// The API reads and writes the row as one step: completing it here
		// would lose the change of a call made at the same time.
		return writeEquipment(ctx, api, http.MethodPatch, idPath("equipments", in.ID, ""), changes)
	})

// writeEquipment sends an equipment to the API and answers the one stored.
func writeEquipment(ctx context.Context, api call, method, path string, body row) (out oneEquipment, err error) {
	if err = api(ctx, method, path, body, &out.Equipment); err == nil {
		withoutFiles(out.Equipment)
	}
	return out, err
}

// newTask is a task of a list. Its fields take any JSON value: the protocol's
// library would refuse the whole call at the first one of the wrong type,
// where the API lists every task at fault.
type newTask struct {
	Name              any `json:"name,omitempty" jsonschema:"required, a text: what is done, such as Replace the impeller"`
	Description       any `json:"description,omitempty" jsonschema:"a text: details, such as the page of the manual"`
	Kind              any `json:"kind,omitempty" jsonschema:"interval (the default) or expiry, for a part with a printed expiry date"`
	MonthsInterval    any `json:"months_interval,omitempty" jsonschema:"a whole number, not a text: due again after this many months; an interval task needs this, hours_interval or both"`
	HoursInterval     any `json:"hours_interval,omitempty" jsonschema:"a whole number, not a text: due again after this many hours of the hour-meter; only on an equipment with tracks_hours"`
	CurrentExpiryDate any `json:"current_expiry_date,omitempty" jsonschema:"expiry tasks only: the expiry date (YYYY-MM-DD) of the part fitted now; leave it out when the user has not given it"`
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

// jobFields are what logging and updating an intervention both take.
type jobFields struct {
	TaskID           *int     `json:"task_id,omitempty" jsonschema:"the task it was done for; leave it out for a one-off, which takes equipment_id and exceptional_label"`
	EquipmentID      *int     `json:"equipment_id,omitempty" jsonschema:"one-off only: the equipment it was done on"`
	ExceptionalLabel *string  `json:"exceptional_label,omitempty" jsonschema:"one-off only: what was done, such as Replaced a hose"`
	Date             *string  `json:"date,omitempty" jsonschema:"the day it was done (YYYY-MM-DD), as the user says; never invent one"`
	Location         *string  `json:"location,omitempty" jsonschema:"where it was done"`
	PerformedBy      *string  `json:"performed_by,omitempty" jsonschema:"who did it"`
	Comments         *string  `json:"comments,omitempty" jsonschema:"free text"`
	HoursAt          *float64 `json:"hours_at,omitempty" jsonschema:"the hour-meter reading when it was done, only as the user gives it; a higher one raises the equipment's reading"`
	ExpiryDate       *string  `json:"expiry_date,omitempty" jsonschema:"required on an expiry task, and only there: the expiry date (YYYY-MM-DD) of the part fitted"`
	MeterStart       *float64 `json:"meter_start,omitempty" jsonschema:"refused: an hour-meter replacement is recorded or changed in the app"`
}

// replacementRefused is the refusal of anything that records or changes an
// hour-meter replacement: that stays in the app.
const replacementRefused = "an hour-meter replacement is recorded or changed in the app, not by an agent"

// refusedJob is the refusal of a batch, for the job at this place in the list.
func refusedJob(index int, reason string) error {
	return fmt.Errorf("interventions[%d]: %s. Nothing was stored.", index, reason)
}

type logInterventionsIn struct {
	Space         string      `json:"space" jsonschema:"the space's slug, as list_spaces gives it"`
	Interventions []jobFields `json:"interventions" jsonschema:"1 to 50 jobs of the space, even when there is only one"`
}

// loggedInterventions is the API's answer without its undo: an agent has
// none.
type loggedInterventions struct {
	Interventions []row `json:"interventions"`
}

var logInterventions = define(Change, "log_interventions",
	"Log work that was done, as interventions, all or none. Always a list, even for one job. Each job has a date, and either task_id, or equipment_id and exceptional_label for a one-off. As in the app, a higher hours_at raises the equipment's reading and a task's set-aside ends. A repeated call logs the jobs twice: check with list_interventions first when unsure.",
	[]string{"POST /spaces/:slug/interventions/batch"},
	func(ctx context.Context, api call, in logInterventionsIn) (out loggedInterventions, err error) {
		for i, job := range in.Interventions {
			if job.MeterStart != nil {
				return out, refusedJob(i, replacementRefused)
			}
		}
		body := struct {
			Interventions        []jobFields `json:"interventions"`
			RefuseOtherEquipment bool        `json:"refuse_other_equipment"`
		}{in.Interventions, true}
		if err := api(ctx, http.MethodPost, spacePath(in.Space, "/interventions/batch"), body, &out); err != nil {
			return out, err
		}
		for _, r := range out.Interventions {
			withoutFiles(r)
		}
		return out, nil
	})

type updateInterventionIn struct {
	ID int `json:"id" jsonschema:"the intervention's id, as list_interventions or search gives it"`
	jobFields
}

type updatedIntervention struct {
	Intervention row    `json:"intervention"`
	Warning      string `json:"warning,omitempty" jsonschema:"something to tell the user"`
}

var updateIntervention = define(Change, "update_intervention",
	"Change fields of an intervention; those you do not send are kept. Send \"\" to clear a text, and null to clear hours_at or task_id. To move it to a task of the other kind, send expiry_date, or null to drop it. An hour-meter replacement cannot be changed. When the answer has a warning, tell the user.",
	[]string{"GET /interventions/:id", "PATCH /interventions/:id"},
	func(ctx context.Context, api call, in updateInterventionIn) (out updatedIntervention, err error) {
		changes, err := sent(ctx)
		if err != nil {
			return out, err
		}
		delete(changes, "id")
		if err := notReplacement(ctx, api, in.ID); err != nil {
			return out, err
		}
		if in.MeterStart != nil {
			return out, errors.New(replacementRefused + ". Nothing was changed.")
		}
		answer := row{}
		if err := api(ctx, http.MethodPatch, idPath("interventions", in.ID, ""), changes, &answer); err != nil {
			return out, err
		}
		// At most one of the two: a reading raised from this intervention is
		// one that it carries, so not one in doubt.
		for field, warning := range map[string]func(float64) string{
			"reading_in_doubt": readingInDoubt,
			"reading_raised":   readingRaised,
		} {
			if told := readingWarning(answer, field, warning); told != "" {
				out.Warning = told
			}
		}
		withoutFiles(answer)
		out.Intervention = answer
		return out, nil
	})

// notReplacement refuses an hour-meter replacement: no tool changes one. An
// intervention is one for its whole life, so what is read here still holds
// when it is written.
func notReplacement(ctx context.Context, api call, id int) error {
	intervention, err := getRow(ctx, api, idPath("interventions", id, ""))
	if err != nil {
		return err
	}
	if intervention["meter_start"] != nil {
		return errors.New(replacementRefused + ". Nothing was changed.")
	}
	return nil
}

// readingWarning takes a reading the API reports out of its answer, and says
// it in words; "" when the answer has none.
func readingWarning(answer row, field string, words func(float64) string) string {
	reading, ok := answer[field].(map[string]any)
	if !ok {
		return ""
	}
	delete(answer, field)
	hours, _ := reading["hours"].(float64)
	return words(hours)
}

// readingRaised is what an agent tells the user when a change that sent nothing
// of the reading raises it.
func readingRaised(hours float64) string {
	return "This change raised the equipment's hour-meter reading to " + hoursText(hours) +
		" h, the hours_at already recorded on this intervention. Tell the user to check it in the app, where a wrong reading is corrected."
}

// hoursText is a reading as a person writes it.
func hoursText(hours float64) string {
	return strconv.FormatFloat(hours, 'f', -1, 64)
}

// readingInDoubt is what an agent tells the user when a change leaves the
// reading in doubt.
func readingInDoubt(hours float64) string {
	return "The equipment's hour-meter reading is still " + hoursText(hours) +
		" h, and no intervention records it any more. Tell the user to check it in the app, where a wrong reading is corrected."
}

type updateTaskIn struct {
	ID                int     `json:"id" jsonschema:"the task's id, as list_tasks or search gives it"`
	Name              *string `json:"name,omitempty"`
	Description       *string `json:"description,omitempty" jsonschema:"details, such as the page of the manual"`
	MonthsInterval    *int    `json:"months_interval,omitempty" jsonschema:"due again after this many months"`
	HoursInterval     *int    `json:"hours_interval,omitempty" jsonschema:"due again after this many hours of the hour-meter; only on an equipment with tracks_hours"`
	CurrentExpiryDate *string `json:"current_expiry_date,omitempty" jsonschema:"expiry tasks only: the expiry date (YYYY-MM-DD) of the part fitted now, only as the user gives it"`
	Today             string  `json:"today,omitempty" jsonschema:"the user's own current date (YYYY-MM-DD), for their timezone"`
}

var updateTask = define(Change, "update_task",
	"Change fields of a task; those you do not send are kept. Send \"\" to clear the description or current_expiry_date, and null to clear an interval; an interval task keeps at least one. Its kind and its equipment cannot change.",
	[]string{"PATCH /tasks/:id"},
	func(ctx context.Context, api call, in updateTaskIn) (out oneTask, err error) {
		changes, err := sent(ctx)
		if err != nil {
			return out, err
		}
		delete(changes, "id")
		delete(changes, "today")
		if err = api(ctx, http.MethodPatch, dated(idPath("tasks", in.ID, ""), in.Today), changes, &out.Task); err == nil {
			withoutFiles(out.Task)
		}
		return out, err
	})

type equipmentHoursIn struct {
	ID    int     `json:"id" jsonschema:"the equipment's id"`
	Hours float64 `json:"hours" jsonschema:"the reading of the hour-meter as the user gives it; never invent one"`
}

var updateEquipmentHours = define(Change, "update_equipment_hours",
	"Record the reading of an equipment's hour-meter, as the user gives it. It only raises the reading, or confirms the same one, which refreshes its date. A lower one is refused: the user corrects a wrong reading in the app, which is also where an hour-meter replacement is recorded.",
	[]string{"PUT /equipments/:id/hours"},
	func(ctx context.Context, api call, in equipmentHoursIn) (oneEquipment, error) {
		return writeEquipment(ctx, api, http.MethodPut, idPath("equipments", in.ID, "/hours"), row{"hours": in.Hours})
	})

type createGroupIn struct {
	Space string  `json:"space" jsonschema:"the space's slug, as list_spaces gives it"`
	Name  string  `json:"name"`
	Icon  *string `json:"icon,omitempty" jsonschema:"one emoji"`
}

type updateGroupIn struct {
	ID   int     `json:"id" jsonschema:"the group's id, as list_groups gives it"`
	Name *string `json:"name,omitempty"`
	Icon *string `json:"icon,omitempty" jsonschema:"one emoji"`
}

type oneGroup struct {
	Group row `json:"group"`
}

var createGroup = define(Change, "create_group",
	"Create a group in a space: a named set of equipments that organises them, such as Winches. Put equipments in it with update_equipment and group_id. First check with list_groups that it is not there already.",
	[]string{"POST /spaces/:slug/groups"},
	func(ctx context.Context, api call, in createGroupIn) (out oneGroup, err error) {
		fields, err := sent(ctx)
		if err != nil {
			return out, err
		}
		delete(fields, "space")
		err = api(ctx, http.MethodPost, spacePath(in.Space, "/groups"), fields, &out.Group)
		return out, err
	})

var updateGroup = define(Change, "update_group",
	"Rename a group or change its icon; what you do not send is kept. Send \"\" as icon for the default one. Equipments join or leave it with update_equipment and group_id.",
	[]string{"PATCH /groups/:id"},
	func(ctx context.Context, api call, in updateGroupIn) (out oneGroup, err error) {
		changes, err := sent(ctx)
		if err != nil {
			return out, err
		}
		delete(changes, "id")
		err = api(ctx, http.MethodPatch, idPath("groups", in.ID, ""), changes, &out.Group)
		return out, err
	})
