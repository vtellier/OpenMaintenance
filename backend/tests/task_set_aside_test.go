package tests

import (
	"database/sql"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #315 (slice 2): a task that cannot be done yet is set aside, with a
// reason, a note, a return date and the day it was set aside
// (doc/data-model.md, "Set aside"; ADR 0014). These tests pin the API
// contract: PUT and DELETE /api/tasks/{id}/set-aside, set_aside on every
// task answer, each refusal with its reason, and the return on the until
// date by the request's today.

// asideServer returns a server whose clock is testClock, one equipment in
// service (commissioned a month ago) with one monthly task on it, and the
// ids of the equipment and the task.
func asideServer(t *testing.T) (*echo.Echo, *handlers.Handler, int, int) {
	t.Helper()
	e, h, _ := newTestServer(t)
	useTestClock(h)
	commissioned := day(-30)
	eqID := seedEquipmentWith(t, h, &models.Equipment{Name: "Boat", CommissionedAt: &commissioned})
	task := createTaskJSON(t, e, map[string]any{"equipment_id": eqID, "name": "Bilge check", "months_interval": 1})
	return e, h, eqID, int(task["id"].(float64))
}

// asideColumns reads the set-aside columns of a task straight from the
// table: what the API answers is computed from them, and a refused write
// stores nothing.
func asideColumns(t *testing.T, h *handlers.Handler, taskID int) (reason, note, until, since sql.NullString) {
	t.Helper()
	err := h.DB.QueryRow(
		"SELECT aside_reason, aside_note, aside_until, aside_since FROM tasks WHERE id = ?", taskID,
	).Scan(&reason, &note, &until, &since)
	if err != nil {
		t.Fatalf("read the set-aside columns: %v", err)
	}
	return
}

// setAsideOf returns the set_aside object of a task answer, or nil.
func setAsideOf(task map[string]any) map[string]any {
	sa, _ := task["set_aside"].(map[string]any)
	return sa
}

// decommissionEquipment puts an equipment out of service as of yesterday.
func decommissionEquipment(t *testing.T, e *echo.Echo, eqID int, name string) {
	t.Helper()
	expectJSON(t, send(t, e, http.MethodPut, "/api/equipments/"+itoa(eqID), map[string]any{
		"name": name, "decommissioned_at": day(-1),
	}), http.StatusOK, "decommission")
}

// backInService returns a decommissioned equipment to service.
func backInService(t *testing.T, e *echo.Echo, eqID int, name string) {
	t.Helper()
	expectJSON(t, send(t, e, http.MethodPut, "/api/equipments/"+itoa(eqID), map[string]any{
		"name": name,
	}), http.StatusOK, "back in service")
}

// Issue #315: PUT sets the task aside and answers it; every route that
// answers the task shows the same set_aside, and the due fields are
// unchanged: a set-aside task still says how late it is (ADR 0014).
func TestSetAside_PutAnswersTheTaskAndEveryReadShowsIt(t *testing.T) {
	e, h, eqID, taskID := asideServer(t)
	path := "/api/tasks/" + itoa(taskID) + "/set-aside?today=" + day(0)

	answer := expectJSON(t, send(t, e, http.MethodPut, path, map[string]any{
		"reason": "professional", "note": "Rigger", "until": day(5), "since": day(-3),
	}), http.StatusOK, "set aside")
	sa := setAsideOf(answer)
	if sa == nil {
		t.Fatalf("answer has no set_aside: %v", answer)
	}
	if sa["reason"] != "professional" || sa["note"] != "Rigger" || sa["until"] != day(5) || sa["since"] != day(-3) {
		t.Errorf("set_aside = %v, want reason professional, note Rigger, until %s, since %s", sa, day(5), day(-3))
	}
	if answer["due_status"] == nil {
		t.Errorf("answer has no due_status: %v", answer)
	}

	reason, note, until, since := asideColumns(t, h, taskID)
	if reason.String != "professional" || note.String != "Rigger" || until.String != day(5) || since.String != day(-3) {
		t.Errorf("columns = %q %q %q %q, want the four values sent", reason.String, note.String, until.String, since.String)
	}

	reads := []struct {
		name string
		rec  *httptest.ResponseRecorder
	}{
		{"read", send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil)},
		{"the space's list", send(t, e, http.MethodGet, "/api/spaces/my-space/tasks?today="+day(0), nil)},
		{"the equipment's list", send(t, e, http.MethodGet, "/api/equipments/"+itoa(eqID)+"/tasks?today="+day(0), nil)},
	}
	for _, r := range reads {
		task := answeredTask(t, r.rec)
		sa := setAsideOf(task)
		if sa == nil || sa["reason"] != "professional" || sa["since"] != day(-3) {
			t.Errorf("%s: set_aside = %v, want the stored one", r.name, sa)
		}
	}
}

// Issue #315: without since, it is the request's today; a change without
// since keeps it while the task is still set aside, and takes today once
// the old set-aside has reached its until date. A PUT replaces the four
// values: an until not sent is cleared.
func TestSetAside_SinceDefaultsToTodayAndIsKeptWhileSetAside(t *testing.T) {
	e, _, _, taskID := asideServer(t)
	path := "/api/tasks/" + itoa(taskID) + "/set-aside"

	a := expectJSON(t, send(t, e, http.MethodPut, path+"?today="+day(0), map[string]any{
		"reason": "part", "since": day(-3), "until": day(5),
	}), http.StatusOK, "set aside")
	if sa := setAsideOf(a); sa == nil || sa["since"] != day(-3) || sa["until"] != day(5) {
		t.Errorf("set_aside = %v, want since %s and until %s", sa, day(-3), day(5))
	}

	// A change that sends no since keeps it, and no until clears it.
	b := expectJSON(t, send(t, e, http.MethodPut, path+"?today="+day(0), map[string]any{
		"reason": "professional",
	}), http.StatusOK, "change")
	sa := setAsideOf(b)
	if sa == nil || sa["reason"] != "professional" || sa["since"] != day(-3) {
		t.Errorf("set_aside = %v, want reason professional and the kept since %s", sa, day(-3))
	}
	if _, ok := sa["until"]; ok {
		t.Errorf("set_aside has until = %v, want it cleared", sa["until"])
	}

	// Once the old set-aside has reached its until date, the task is no
	// longer set aside: a change without since takes the request's today.
	expectJSON(t, send(t, e, http.MethodPut, path+"?today="+day(0), map[string]any{
		"reason": "part", "since": day(-3), "until": day(1),
	}), http.StatusOK, "set aside until tomorrow")
	c := expectJSON(t, send(t, e, http.MethodPut, path+"?today="+day(1), map[string]any{
		"reason": "moment",
	}), http.StatusOK, "change on the until date")
	if sa := setAsideOf(c); sa == nil || sa["since"] != day(1) {
		t.Errorf("set_aside = %v, want since %s (the old one had reached its until date)", sa, day(1))
	}

	// A task never set aside gets the request's today.
	e2, _, _, task2 := asideServer(t)
	d := expectJSON(t, send(t, e2, http.MethodPut, "/api/tasks/"+itoa(task2)+"/set-aside?today="+day(0), map[string]any{
		"reason": "other", "note": "Spring haul-out",
	}), http.StatusOK, "set aside without since")
	if sa := setAsideOf(d); sa == nil || sa["since"] != day(0) {
		t.Errorf("set_aside = %v, want since %s", sa, day(0))
	}
}

// Issue #315: from the until date on (the request's today), the API no
// longer returns set_aside. Nothing is rewritten in the database.
func TestSetAside_ReturnsOnTheUntilDate(t *testing.T) {
	e, h, _, taskID := asideServer(t)
	path := "/api/tasks/" + itoa(taskID) + "/set-aside"
	expectJSON(t, send(t, e, http.MethodPut, path+"?today="+day(0), map[string]any{
		"reason": "part", "until": day(1),
	}), http.StatusOK, "set aside")

	for _, q := range []string{day(-1), day(0)} {
		task := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+q, nil), http.StatusOK, "read before the until date")
		if setAsideOf(task) == nil {
			t.Errorf("today=%s: no set_aside, want it before %s", q, day(1))
		}
	}
	task := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(1), nil), http.StatusOK, "read on the until date")
	if sa := setAsideOf(task); sa != nil {
		t.Errorf("today=%s: set_aside = %v, want none from the until date on", day(1), sa)
	}
	list := decodeList(t, send(t, e, http.MethodGet, "/api/spaces/my-space/tasks?today="+day(1), nil))
	if sa := setAsideOf(list[0]); sa != nil {
		t.Errorf("list on the until date: set_aside = %v, want none", sa)
	}

	// Nothing is rewritten in the database.
	reason, _, until, _ := asideColumns(t, h, taskID)
	if reason.String != "part" || until.String != day(1) {
		t.Errorf("columns = %q, %q, want the stored set-aside kept", reason.String, until.String)
	}
}

// Issue #315: DELETE brings the task back and answers it. On a task that is
// not set aside, it changes nothing and answers the same.
func TestSetAside_BringBack(t *testing.T) {
	e, h, _, taskID := asideServer(t)
	base := "/api/tasks/" + itoa(taskID) + "/set-aside"
	expectJSON(t, send(t, e, http.MethodPut, base+"?today="+day(0), map[string]any{
		"reason": "other", "note": "Spring haul-out", "until": day(5), "since": day(-2),
	}), http.StatusOK, "set aside")

	answer := expectJSON(t, send(t, e, http.MethodDelete, base+"?today="+day(0), nil), http.StatusOK, "bring back")
	if sa := setAsideOf(answer); sa != nil {
		t.Errorf("answer set_aside = %v, want none", sa)
	}
	if answer["name"] != "Bilge check" {
		t.Errorf("answer name = %v, want the task", answer["name"])
	}
	reason, note, until, since := asideColumns(t, h, taskID)
	if reason.Valid || note.Valid || until.Valid || since.Valid {
		t.Errorf("columns = %q %q %q %q, want all NULL", reason.String, note.String, until.String, since.String)
	}
	task := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil), http.StatusOK, "read")
	if setAsideOf(task) != nil {
		t.Errorf("read set_aside = %v, want none", setAsideOf(task))
	}

	// On a task that is not set aside, it changes nothing and answers the same.
	again := expectJSON(t, send(t, e, http.MethodDelete, base+"?today="+day(0), nil), http.StatusOK, "bring back again")
	if setAsideOf(again) != nil || again["name"] != "Bilge check" {
		t.Errorf("second bring back answered %v", again)
	}

	// A stored set-aside past its until date is cleared too: the old values
	// are cleared at the next change.
	expectJSON(t, send(t, e, http.MethodPut, base+"?today="+day(0), map[string]any{
		"reason": "part", "until": day(1),
	}), http.StatusOK, "set aside until tomorrow")
	expectJSON(t, send(t, e, http.MethodDelete, base+"?today="+day(1), nil), http.StatusOK, "bring back on the until date")
	reason, _, until, _ = asideColumns(t, h, taskID)
	if reason.Valid || until.Valid {
		t.Errorf("columns = %q, %q, want them cleared", reason.String, until.String)
	}

	// A malformed today is refused like on every task route.
	rec := send(t, e, http.MethodDelete, base+"?today=tomorrow", nil)
	if rec.Code != http.StatusBadRequest || errorOf(t, rec) != "today must be a YYYY-MM-DD date" {
		t.Errorf("got %d (%s), want 400 today must be a YYYY-MM-DD date", rec.Code, rec.Body.String())
	}
}

// Issue #315: each refusal answers 400 with its reason and stores nothing.
func TestSetAside_Refusals(t *testing.T) {
	tests := []struct {
		name      string
		body      map[string]any
		query     string
		wantError string
	}{
		{"no reason", map[string]any{}, "", "reason must be professional, part, moment or other"},
		{"an unknown reason", map[string]any{"reason": "wind"}, "", "reason must be professional, part, moment or other"},
		{"other with no note", map[string]any{"reason": "other"}, "", "Say what the task needs"},
		{"other with a blank note", map[string]any{"reason": "other", "note": "  "}, "", "Say what the task needs"},
		{"a note of 101 characters", map[string]any{"reason": "part", "note": strings.Repeat("x", 101)}, "", "note is longer than 100 characters"},
		{"a note of 101 accented characters", map[string]any{"reason": "part", "note": strings.Repeat("é", 101)}, "", "note is longer than 100 characters"},
		{"an until that is not a date", map[string]any{"reason": "part", "until": "01/06/2026"}, "", "until must be a YYYY-MM-DD date"},
		{"a since that is not a date", map[string]any{"reason": "part", "since": "01/06/2026"}, "", "since must be a YYYY-MM-DD date"},
		{"an until of today", map[string]any{"reason": "part", "until": day(0)}, "?today=" + day(0), "until must be after today"},
		{"an until before today", map[string]any{"reason": "part", "until": day(-1)}, "?today=" + day(0), "until must be after today"},
		{"a since after today", map[string]any{"reason": "part", "since": day(1)}, "?today=" + day(0), "since cannot be after today"},
		{"a malformed today", map[string]any{"reason": "part"}, "?today=tomorrow", "today must be a YYYY-MM-DD date"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			e, h, _, taskID := asideServer(t)
			rec := send(t, e, http.MethodPut, "/api/tasks/"+itoa(taskID)+"/set-aside"+tt.query, tt.body)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("got %d (%s), want 400", rec.Code, rec.Body.String())
			}
			if errorOf(t, rec) != tt.wantError {
				t.Errorf("error = %q, want %q", errorOf(t, rec), tt.wantError)
			}
			reason, note, until, since := asideColumns(t, h, taskID)
			if reason.Valid || note.Valid || until.Valid || since.Valid {
				t.Errorf("a refused set-aside stored %q %q %q %q", reason.String, note.String, until.String, since.String)
			}
		})
	}
}

// Issue #315: the boundaries are accepted — a note of exactly 100
// characters, trimmed; a since of today; an until of the next day.
func TestSetAside_AcceptsTheBoundaries(t *testing.T) {
	e, _, _, taskID := asideServer(t)
	path := "/api/tasks/" + itoa(taskID) + "/set-aside?today=" + day(0)

	answer := expectJSON(t, send(t, e, http.MethodPut, path, map[string]any{
		"reason": "other", "note": strings.Repeat("x", 100), "until": day(1), "since": day(0),
	}), http.StatusOK, "set aside at the boundaries")
	sa := setAsideOf(answer)
	if sa == nil || sa["note"] != strings.Repeat("x", 100) || sa["until"] != day(1) || sa["since"] != day(0) {
		t.Errorf("set_aside = %v, want the boundary values", sa)
	}

	trimmed := expectJSON(t, send(t, e, http.MethodPut, path, map[string]any{
		"reason": "other", "note": "  Rigger  ",
	}), http.StatusOK, "set aside with a padded note")
	if sa := setAsideOf(trimmed); sa == nil || sa["note"] != "Rigger" {
		t.Errorf("set_aside = %v, want the note trimmed", sa)
	}

	// 100 characters are counted in runes, not bytes: accented ones included.
	accented := expectJSON(t, send(t, e, http.MethodPut, path, map[string]any{
		"reason": "other", "note": strings.Repeat("é", 100),
	}), http.StatusOK, "set aside with a note of 100 accented characters")
	if sa := setAsideOf(accented); sa == nil || sa["note"] != strings.Repeat("é", 100) {
		t.Errorf("set_aside = %v, want the 100 accented characters kept", sa)
	}
}

// Issue #315: PUT and DELETE answer the task as stored, with the updated_at
// their write set, not the one the task had when the request started.
func TestSetAside_AnswersTheNewUpdatedAt(t *testing.T) {
	e, _, _, taskID := asideServer(t)
	base := "/api/tasks/" + itoa(taskID) + "/set-aside"
	read := func() map[string]any {
		return expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil), http.StatusOK, "read")
	}

	before := read()["updated_at"]
	put := expectJSON(t, send(t, e, http.MethodPut, base+"?today="+day(0), map[string]any{
		"reason": "part", "since": day(-2),
	}), http.StatusOK, "set aside")
	if put["updated_at"] == before {
		t.Errorf("PUT answered the old updated_at %v", before)
	}
	if stored := read()["updated_at"]; put["updated_at"] != stored {
		t.Errorf("PUT answered updated_at %v, the stored one is %v", put["updated_at"], stored)
	}

	broughtBack := expectJSON(t, send(t, e, http.MethodDelete, base+"?today="+day(0), nil), http.StatusOK, "bring back")
	if stored := read()["updated_at"]; broughtBack["updated_at"] != stored {
		t.Errorf("DELETE answered updated_at %v, the stored one is %v", broughtBack["updated_at"], stored)
	}
}

// Issue #315: setting a task aside changes nothing about when it is due:
// due_status, next_due_date, due_in_days and the urgency are the same before,
// in the answer and after (doc/data-model.md, "Set aside"; ADR 0014).
func TestSetAside_ChangesNothingAboutTheDueFields(t *testing.T) {
	e, _, _, taskID := asideServer(t)
	path := "/api/tasks/" + itoa(taskID)
	dueFields := []string{"due_status", "due_trigger", "next_due_date", "due_in_days", "urgency"}

	before := expectJSON(t, send(t, e, http.MethodGet, path+"?today="+day(0), nil), http.StatusOK, "read before")
	if before["due_status"] == nil {
		t.Fatalf("the fixture task has no due_status: %v", before)
	}
	answer := expectJSON(t, send(t, e, http.MethodPut, path+"/set-aside?today="+day(0), map[string]any{
		"reason": "part", "note": "Propeller", "until": day(5), "since": day(-3),
	}), http.StatusOK, "set aside")
	after := expectJSON(t, send(t, e, http.MethodGet, path+"?today="+day(0), nil), http.StatusOK, "read after")

	for _, field := range dueFields {
		if answer[field] != before[field] || after[field] != before[field] {
			t.Errorf("%s = %v, then %v, then %v, want it unchanged", field, before[field], answer[field], after[field])
		}
	}
}

// Issue #315: a refused PUT keeps the previous set-aside, stored and answered.
func TestSetAside_ARefusedPutKeepsThePreviousOne(t *testing.T) {
	e, h, _, taskID := asideServer(t)
	base := "/api/tasks/" + itoa(taskID) + "/set-aside"
	expectJSON(t, send(t, e, http.MethodPut, base+"?today="+day(0), map[string]any{
		"reason": "part", "note": "Propeller", "until": day(5), "since": day(-2),
	}), http.StatusOK, "set aside")

	rec := send(t, e, http.MethodPut, base+"?today="+day(0), map[string]any{"reason": "wind"})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("got %d (%s), want 400", rec.Code, rec.Body.String())
	}

	reason, note, until, since := asideColumns(t, h, taskID)
	if reason.String != "part" || note.String != "Propeller" || until.String != day(5) || since.String != day(-2) {
		t.Errorf("columns = %q %q %q %q, want the previous set-aside kept", reason.String, note.String, until.String, since.String)
	}
	task := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil), http.StatusOK, "read")
	sa := setAsideOf(task)
	if sa == nil || sa["reason"] != "part" || sa["note"] != "Propeller" || sa["since"] != day(-2) {
		t.Errorf("set_aside = %v, want the previous one answered", sa)
	}
}

// Issue #315: any task of an equipment in service can be set aside, an
// incomplete one and an expiry one included (doc/data-model.md, "Set aside").
func TestSetAside_IncompleteAndExpiryTasks(t *testing.T) {
	t.Run("an incomplete task", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		useTestClock(h)
		eqID := seedEquipment(t, h) // no commissioned_at: no date baseline
		task := createTaskJSON(t, e, map[string]any{"equipment_id": eqID, "name": "Bilge check", "months_interval": 1})
		if task["due_status"] != "incomplete" {
			t.Fatalf("due_status = %v, want incomplete", task["due_status"])
		}
		taskID := int(task["id"].(float64))

		answer := expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(taskID)+"/set-aside?today="+day(0), map[string]any{
			"reason": "moment",
		}), http.StatusOK, "set aside")
		sa := setAsideOf(answer)
		if sa == nil || sa["reason"] != "moment" || sa["since"] != day(0) {
			t.Errorf("set_aside = %v, want moment since %s", sa, day(0))
		}
		if answer["due_status"] != "incomplete" {
			t.Errorf("due_status = %v, want incomplete still", answer["due_status"])
		}
		reason, _, _, since := asideColumns(t, h, taskID)
		if reason.String != "moment" || since.String != day(0) {
			t.Errorf("columns = %q, %q, want the set-aside stored", reason.String, since.String)
		}
	})

	t.Run("an expiry task", func(t *testing.T) {
		e, _, eqID, _ := asideServer(t)
		task := createTaskJSON(t, e, map[string]any{
			"equipment_id": eqID, "name": "Replace CO2 cartridge", "kind": "expiry", "current_expiry_date": day(12),
		})
		taskID := int(task["id"].(float64))

		answer := expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(taskID)+"/set-aside?today="+day(0), map[string]any{
			"reason": "part", "note": "Cartridge",
		}), http.StatusOK, "set aside")
		sa := setAsideOf(answer)
		if sa == nil || sa["reason"] != "part" || sa["note"] != "Cartridge" || sa["since"] != day(0) {
			t.Errorf("set_aside = %v, want part, Cartridge, since %s", sa, day(0))
		}
		if answer["due_status"] != task["due_status"] || answer["next_due_date"] != task["next_due_date"] {
			t.Errorf("the due fields changed: before %v, answer %v", task, answer)
		}
	})
}

// Issue #315: DELETE on a decommissioned equipment still clears the stored
// set-aside: bringing the task back does not wait for the equipment, and
// nothing comes back with it.
func TestSetAside_BringBackOnDecommissionedEquipment(t *testing.T) {
	e, h, eqID, taskID := asideServer(t)
	base := "/api/tasks/" + itoa(taskID) + "/set-aside"
	expectJSON(t, send(t, e, http.MethodPut, base+"?today="+day(0), map[string]any{
		"reason": "part", "since": day(-2),
	}), http.StatusOK, "set aside")

	decommissionEquipment(t, e, eqID, "Boat")

	answer := expectJSON(t, send(t, e, http.MethodDelete, base+"?today="+day(0), nil), http.StatusOK, "bring back")
	if sa := setAsideOf(answer); sa != nil {
		t.Errorf("answer set_aside = %v, want none", sa)
	}
	reason, note, until, since := asideColumns(t, h, taskID)
	if reason.Valid || note.Valid || until.Valid || since.Valid {
		t.Errorf("columns = %q %q %q %q, want all NULL", reason.String, note.String, until.String, since.String)
	}

	// Back in service, nothing comes back: the set-aside was cleared.
	backInService(t, e, eqID, "Boat")
	task := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil), http.StatusOK, "read")
	if sa := setAsideOf(task); sa != nil {
		t.Errorf("set_aside = %v back in service, want none", sa)
	}
}

// Issue #315: a task that matches none answers 404 on both routes.
func TestSetAside_UnknownTask(t *testing.T) {
	e, _, _, _ := asideServer(t)
	rec := send(t, e, http.MethodPut, "/api/tasks/9999/set-aside?today="+day(0), map[string]any{"reason": "part"})
	if rec.Code != http.StatusNotFound {
		t.Errorf("PUT: got %d (%s), want 404", rec.Code, rec.Body.String())
	}
	rec = send(t, e, http.MethodDelete, "/api/tasks/9999/set-aside?today="+day(0), nil)
	if rec.Code != http.StatusNotFound {
		t.Errorf("DELETE: got %d (%s), want 404", rec.Code, rec.Body.String())
	}
}

// Issue #315: on a decommissioned equipment, set_aside is not returned and
// setting aside is refused; the stored values come back with the equipment.
func TestSetAside_DecommissionedEquipment(t *testing.T) {
	e, h, eqID, taskID := asideServer(t)
	base := "/api/tasks/" + itoa(taskID) + "/set-aside"
	expectJSON(t, send(t, e, http.MethodPut, base+"?today="+day(0), map[string]any{
		"reason": "part", "since": day(-2),
	}), http.StatusOK, "set aside")

	decommissionEquipment(t, e, eqID, "Boat")

	task := expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil), http.StatusOK, "read")
	if sa := setAsideOf(task); sa != nil {
		t.Errorf("set_aside = %v on a decommissioned equipment, want none", sa)
	}
	list := decodeList(t, send(t, e, http.MethodGet, "/api/spaces/my-space/tasks?today="+day(0), nil))
	if sa := setAsideOf(list[0]); sa != nil {
		t.Errorf("list: set_aside = %v on a decommissioned equipment, want none", sa)
	}
	reason, _, _, since := asideColumns(t, h, taskID)
	if reason.String != "part" || since.String != day(-2) {
		t.Errorf("columns = %q, %q, want the set-aside kept stored", reason.String, since.String)
	}

	rec := send(t, e, http.MethodPut, base+"?today="+day(0), map[string]any{"reason": "moment"})
	if rec.Code != http.StatusBadRequest || errorOf(t, rec) != "The equipment is out of service" {
		t.Errorf("got %d (%s), want 400 The equipment is out of service", rec.Code, rec.Body.String())
	}

	// Back in service, the set-aside comes back.
	backInService(t, e, eqID, "Boat")
	task = expectJSON(t, send(t, e, http.MethodGet, "/api/tasks/"+itoa(taskID)+"?today="+day(0), nil), http.StatusOK, "read again")
	if sa := setAsideOf(task); sa == nil || sa["reason"] != "part" || sa["since"] != day(-2) {
		t.Errorf("set_aside = %v, want the stored one back", sa)
	}
}

// Issue #315: a wrongly typed set_aside is ignored too, not a bind error:
// the create and update requests ignore the field whatever its shape.
func TestSetAside_CreateAndUpdateIgnoreAWronglyTypedOne(t *testing.T) {
	e, h, eqID, _ := asideServer(t)

	for _, sent := range []any{"x", []int{1}, map[string]any{"reason": 4}} {
		created := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/tasks", map[string]any{
			"equipment_id": eqID, "name": "Engine check", "months_interval": 6,
			"set_aside": sent,
		}), http.StatusCreated, "create with a wrongly typed set_aside")
		if sa := setAsideOf(created); sa != nil {
			t.Errorf("create answer set_aside = %v, want none (sent %v)", sa, sent)
		}
		newID := int(created["id"].(float64))
		reason, note, until, since := asideColumns(t, h, newID)
		if reason.Valid || note.Valid || until.Valid || since.Valid {
			t.Errorf("create stored %q %q %q %q, want nothing (sent %v)", reason.String, note.String, until.String, since.String, sent)
		}

		expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(newID)+"/set-aside?today="+day(0), map[string]any{
			"reason": "moment", "since": day(-2),
		}), http.StatusOK, "set aside")

		updated := expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(newID)+"?today="+day(0), map[string]any{
			"equipment_id": eqID, "name": "Engine check", "months_interval": 6,
			"set_aside": sent,
		}), http.StatusOK, "update with a wrongly typed set_aside")
		sa := setAsideOf(updated)
		if sa == nil || sa["reason"] != "moment" || sa["since"] != day(-2) {
			t.Errorf("update answer set_aside = %v, want the stored moment since %s (sent %v)", sa, day(-2), sent)
		}
		reason, _, _, since = asideColumns(t, h, newID)
		if reason.String != "moment" || since.String != day(-2) {
			t.Errorf("columns = %q, %q, want the stored set-aside kept (sent %v)", reason.String, since.String, sent)
		}
	}
}

// Issue #315: the task's create and update requests ignore set_aside; an
// update keeps the stored set-aside and answers it.
func TestSetAside_CreateAndUpdateIgnoreIt(t *testing.T) {
	e, h, eqID, _ := asideServer(t)

	created := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/tasks", map[string]any{
		"equipment_id": eqID, "name": "Engine check", "months_interval": 6,
		"set_aside": map[string]any{"reason": "part", "note": "Propeller", "until": day(5), "since": day(-1)},
	}), http.StatusCreated, "create with set_aside")
	if sa := setAsideOf(created); sa != nil {
		t.Errorf("create answer set_aside = %v, want none", sa)
	}
	newID := int(created["id"].(float64))
	reason, note, until, since := asideColumns(t, h, newID)
	if reason.Valid || note.Valid || until.Valid || since.Valid {
		t.Errorf("create stored %q %q %q %q, want nothing", reason.String, note.String, until.String, since.String)
	}

	expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(newID)+"/set-aside?today="+day(0), map[string]any{
		"reason": "moment", "since": day(-2),
	}), http.StatusOK, "set aside")
	updated := expectJSON(t, send(t, e, http.MethodPut, "/api/tasks/"+itoa(newID)+"?today="+day(0), map[string]any{
		"equipment_id": eqID, "name": "Engine check", "months_interval": 6,
		"set_aside": map[string]any{"reason": "other", "note": "Ignored"},
	}), http.StatusOK, "update with set_aside")
	sa := setAsideOf(updated)
	if sa == nil || sa["reason"] != "moment" || sa["since"] != day(-2) {
		t.Errorf("update answer set_aside = %v, want the stored moment since %s", sa, day(-2))
	}
	reason, _, _, since = asideColumns(t, h, newID)
	if reason.String != "moment" || since.String != day(-2) {
		t.Errorf("columns = %q, %q, want the stored set-aside kept", reason.String, since.String)
	}
}
