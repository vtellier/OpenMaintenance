package handlers

// The PATCH routes change the fields they are sent and keep the others, by the
// rules of the PUT routes (doc/data-model.md, "Changing some fields"). Each
// reads its row, completes it with the changes and writes it under
// Handler.rowEdits, which the PUT routes take too: no edit is lost to another.

import (
	"encoding/json"
	"maps"

	"github.com/labstack/echo/v4"
)

// readChanges reads the body of a PATCH: the fields it sends, a null one
// included. When it cannot, it has answered the refusal and ok is false.
func readChanges(ctx echo.Context) (changes map[string]any, ok bool, err error) {
	if err := json.NewDecoder(ctx.Request().Body).Decode(&changes); err != nil {
		return nil, false, ctx.JSON(400, map[string]string{"error": err.Error()})
	}
	return changes, true, nil
}

// overlay decodes into out the row with the changed fields over its own.
func overlay(row any, changes map[string]any, out any) error {
	stored, err := json.Marshal(row)
	if err != nil {
		return err
	}
	whole := map[string]any{}
	if err := json.Unmarshal(stored, &whole); err != nil {
		return err
	}
	maps.Copy(whole, changes)
	merged, err := json.Marshal(whole)
	if err != nil {
		return err
	}
	return json.Unmarshal(merged, out)
}
