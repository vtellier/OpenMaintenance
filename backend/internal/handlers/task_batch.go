package handlers

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/apierror"
	dbpackage "github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

const (
	// maxBatchTasks is the most tasks one request creates (doc/data-model.md,
	// "Several tasks at once").
	maxBatchTasks        = 100
	errTaskBatchRefused  = "Some tasks are refused: nothing is created"
	errTaskNameTaken     = "This equipment already has a task with this name"
	errTaskNameTwiceList = "This name is twice in the list, first at place %d"
)

// taskRefusal is one task of a batch that cannot be created: its place in the
// list, from 0, and why.
type taskRefusal struct {
	Index int `json:"index"`
	generated.ErrorResponse
}

var errBatchRefused = errors.New("tasks refused")

var (
	errTasksRefused = apierror.New(generated.ErrorCodeTasksRefused, errTaskBatchRefused, nil)
	errTasksCount   = apierror.New(generated.ErrorCodeTasksCount,
		fmt.Sprintf("tasks must list 1 to %d tasks", maxBatchTasks), apierror.Params{"min": 1, "max": maxBatchTasks})
	errNameTaken = apierror.New(generated.ErrorCodeTaskNameTaken, errTaskNameTaken, nil)
)

// CreateTaskBatch creates a maintenance program in one request, all or none
// (doc/data-model.md, "Several tasks at once"). Each task is checked by the
// rules of the single route, and every one at fault is listed, not only the
// first. The checks and the writes are one transaction, so that two requests
// refusing duplicate names cannot both store them.
func (h *Handler) CreateTaskBatch(ctx echo.Context, slug string, params generated.CreateTaskBatchParams) error {
	today, err := h.clientToday(params.Today)
	if err != nil {
		return answerInvalidTask(ctx, err)
	}
	space, ok, err := h.pathSpace(ctx, slug)
	if !ok {
		return err
	}
	// Each task is decoded on its own: one of the wrong type is at fault like
	// any other, and does not hide the next ones.
	var in struct {
		Tasks                []json.RawMessage `json:"tasks"`
		RefuseDuplicateNames bool              `json:"refuse_duplicate_names"`
	}
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(400, map[string]string{"error": err.Error()})
	}
	if len(in.Tasks) < 1 || len(in.Tasks) > maxBatchTasks {
		return refuse(ctx, 400, errTasksCount)
	}

	tasks := make([]models.Task, len(in.Tasks))
	var refusals []taskRefusal
	err = dbpackage.InWriteTx(h.DB, func(tx *sql.Tx) error {
		names := batchNames{tx: tx, stored: map[int][]string{}, listed: map[int][]namedAt{}}
		for i, raw := range in.Tasks {
			task := &tasks[i]
			reason := decodeTask(raw, task)
			if reason == nil {
				_, err := checkNewTask(tx, space.ID, task)
				if reason, err = taskFault(err); err != nil {
					return err
				}
			}
			// A task refused for something else still holds its name, so
			// that correcting it brings no new refusal.
			if in.RefuseDuplicateNames && task.EquipmentID > 0 {
				taken, err := names.add(space.ID, i, task)
				if err != nil {
					return err
				}
				if reason == nil {
					reason = taken
				}
			}
			if reason != nil {
				refusals = append(refusals, taskRefusal{i, refusalBody(reason)})
			}
		}
		if refusals != nil {
			return errBatchRefused
		}
		for i := range tasks {
			if err := dbpackage.CreateTaskTx(tx, space.ID, &tasks[i]); err != nil {
				return err
			}
		}
		return nil
	})
	if errors.Is(err, errBatchRefused) {
		return ctx.JSON(400, struct {
			generated.ErrorResponse
			Refusals []taskRefusal `json:"refusals"`
		}{refusalBody(errTasksRefused), refusals})
	}
	if err != nil {
		return answerStaleReference(ctx, err)
	}

	for i := range tasks {
		h.enrichTask(&tasks[i], today)
		// A new task has no photo, whatever the body says.
		tasks[i].PhotoCount, tasks[i].PhotoURL = 0, ""
	}
	return ctx.JSON(201, map[string]any{"tasks": tasks})
}

// decodeTask reads one task of the list, or says why it cannot.
func decodeTask(raw json.RawMessage, task *models.Task) (reason error) {
	err := json.Unmarshal(raw, task)
	var wrong *json.UnmarshalTypeError
	switch {
	case err == nil:
		return nil
	case errors.As(err, &wrong):
		field := wrong.Field[strings.LastIndex(wrong.Field, ".")+1:]
		if field == "" {
			field = "a task"
		}
		return refusal(field + " cannot be " + wrong.Value)
	}
	return refusal(err.Error())
}

// taskFault tells a refusal of a task's fields from a failure of the
// server.
func taskFault(err error) (reason, failure error) {
	if isRefusal(err) {
		return err, nil
	}
	return nil, err
}

// batchNames finds the names a batch would repeat on an equipment.
type batchNames struct {
	tx     *sql.Tx
	stored map[int][]string  // by equipment, the names of its tasks
	listed map[int][]namedAt // by equipment, the names earlier in the list
}

type namedAt struct {
	name  string
	index int
}

// add records the name of the task at index, and says why it repeats another:
// one of a task of its equipment, or of an earlier one in the list, ignoring
// case as group names do. The names of an equipment of another space are not
// read: the answer must not tell what they are.
func (n *batchNames) add(spaceID int64, index int, task *models.Task) (taken, failure error) {
	name := strings.TrimSpace(task.Name)
	if name == "" {
		return nil, nil
	}
	stored, read := n.stored[task.EquipmentID]
	if !read {
		of, err := dbpackage.EquipmentSpaceID(n.tx, task.EquipmentID)
		if errors.Is(err, sql.ErrNoRows) || (err == nil && of != spaceID) {
			return nil, nil
		}
		if err != nil {
			return nil, err
		}
		tasks, err := dbpackage.ListTasksByEquipment(n.tx, task.EquipmentID)
		if err != nil {
			return nil, err
		}
		stored = []string{}
		for _, t := range tasks {
			stored = append(stored, strings.TrimSpace(t.Name))
		}
		n.stored[task.EquipmentID] = stored
	}
	listed := n.listed[task.EquipmentID]
	n.listed[task.EquipmentID] = append(listed, namedAt{name, index})
	if slices.ContainsFunc(stored, func(other string) bool { return strings.EqualFold(other, name) }) {
		return errNameTaken, nil
	}
	for _, other := range listed {
		if strings.EqualFold(other.name, name) {
			return apierror.New(generated.ErrorCodeTaskNameTwice,
				fmt.Sprintf(errTaskNameTwiceList, other.index), apierror.Params{"place": other.index}), nil
		}
	}
	return nil, nil
}
