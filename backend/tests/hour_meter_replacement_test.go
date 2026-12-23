package tests

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
)

// Issue #118: an hour-meter replacement is an exceptional intervention with a
// meter_start (doc/data-model.md, "Hour-meter replacement"). The example is
// the document's: a counter replaced on 2014-05-27 at 1434 h, the new one
// from 0 h, which reads 1491 h today.

// replacementFixture is an API with one equipment that tracks hours.
type replacementFixture struct {
	t  *testing.T
	e  *echo.Echo
	eq int
}

func newReplacementFixture(t *testing.T, reading float64) *replacementFixture {
	t.Helper()
	e, h, _ := newTestServer(t)
	return &replacementFixture{t: t, e: e, eq: seedHourEquipment(t, h, reading, 72*time.Hour)}
}

// replacement is the body of an hour-meter replacement of the equipment.
func (f *replacementFixture) replacement(date string, hoursAt, meterStart any) map[string]any {
	return map[string]any{
		"equipment_id": f.eq, "exceptional_label": "Hour-meter replaced",
		"date": date, "hours_at": hoursAt, "meter_start": meterStart,
	}
}

// work is the body of an exceptional intervention that is not a replacement.
func (f *replacementFixture) work(date string, hoursAt any) map[string]any {
	return map[string]any{
		"equipment_id": f.eq, "exceptional_label": "Repair", "date": date, "hours_at": hoursAt,
	}
}

func (f *replacementFixture) log(body map[string]any) map[string]any {
	f.t.Helper()
	return expectJSON(f.t, send(f.t, f.e, http.MethodPost, "/api/spaces/my-space/interventions", body), http.StatusCreated, "log")
}

func (f *replacementFixture) logRefused(body map[string]any, reason string) {
	f.t.Helper()
	got := expectJSON(f.t, send(f.t, f.e, http.MethodPost, "/api/spaces/my-space/interventions", body), http.StatusBadRequest, "log")
	if got["error"] != reason {
		f.t.Errorf("refused with %q, want %q", got["error"], reason)
	}
}

func replacementPath(inv map[string]any) string {
	return "/api/interventions/" + itoa(int(inv["id"].(float64)))
}

func (f *replacementFixture) edit(inv, body map[string]any) map[string]any {
	f.t.Helper()
	return expectJSON(f.t, send(f.t, f.e, http.MethodPut, replacementPath(inv), body), http.StatusOK, "edit")
}

func (f *replacementFixture) editRefused(inv, body map[string]any, reason string) {
	f.t.Helper()
	path := replacementPath(inv)
	before := send(f.t, f.e, http.MethodGet, path, nil).Body.String()
	got := expectJSON(f.t, send(f.t, f.e, http.MethodPut, path, body), http.StatusBadRequest, "edit")
	if got["error"] != reason {
		f.t.Errorf("refused with %q, want %q", got["error"], reason)
	}
	if after := send(f.t, f.e, http.MethodGet, path, nil).Body.String(); after != before {
		f.t.Errorf("a refused edit changed the intervention:\n%s\n%s", before, after)
	}
}

func (f *replacementFixture) equipment() map[string]any {
	f.t.Helper()
	return expectJSON(f.t, send(f.t, f.e, http.MethodGet, "/api/equipments/"+itoa(f.eq), nil), http.StatusOK, "get equipment")
}

func (f *replacementFixture) wantNumber(got map[string]any, key string, want any) {
	f.t.Helper()
	if got[key] != want {
		f.t.Errorf("%s = %v, want %v", key, got[key], want)
	}
}

func (f *replacementFixture) wantInterventions(n int) {
	f.t.Helper()
	body := send(f.t, f.e, http.MethodGet, "/api/spaces/my-space/interventions", nil).Body.String()
	if got := strings.Count(body, `"exceptional_label"`); got != n {
		f.t.Errorf("%d interventions stored, want %d", got, n)
	}
}

func TestReplacement_TotalHoursOfTheExample(t *testing.T) {
	f := newReplacementFixture(t, 1491)
	f.wantNumber(f.equipment(), "hours_total", 1491.0)

	old := f.log(f.work("2013-06-10", 1380))
	f.wantNumber(old, "hours_total", 1380.0)
	replacement := f.log(f.replacement("2014-05-27", 1434, 0))
	f.wantNumber(replacement, "meter_start", 0.0)
	f.wantNumber(replacement, "hours_total", 1434.0)
	sameDay := f.log(f.work("2014-05-27", 2))
	f.wantNumber(sameDay, "hours_total", 1436.0)

	eq := f.equipment()
	f.wantNumber(eq, "hours", 1491.0)
	f.wantNumber(eq, "hours_total", 2925.0)

	// The same totals on every read, and readings stay as read.
	for _, tc := range []struct {
		inv            map[string]any
		reading, total float64
	}{{old, 1380, 1380}, {replacement, 1434, 1434}, {sameDay, 2, 1436}} {
		got := expectJSON(t, send(t, f.e, http.MethodGet, replacementPath(tc.inv), nil), http.StatusOK, "get")
		f.wantNumber(got, "hours_at", tc.reading)
		f.wantNumber(got, "hours_total", tc.total)
	}
	list := send(t, f.e, http.MethodGet, "/api/spaces/my-space/interventions", nil).Body.String()
	for _, want := range []string{`"hours_total":1380`, `"hours_total":1434`, `"hours_total":1436`} {
		if !strings.Contains(list, want) {
			t.Errorf("the list has no %s: %s", want, list)
		}
	}
	equipments := send(t, f.e, http.MethodGet, "/api/spaces/my-space/equipments", nil).Body.String()
	if !strings.Contains(equipments, `"hours_total":2925`) {
		t.Errorf("the equipments list has no total: %s", equipments)
	}

	// Editing, then deleting the replacement recomputes the totals.
	f.edit(replacement, f.replacement("2014-05-27", 1440, 0))
	f.wantNumber(f.equipment(), "hours_total", 2931.0)
	expectJSON(t, send(t, f.e, http.MethodDelete, replacementPath(replacement), nil), http.StatusNoContent, "delete")
	f.wantNumber(f.equipment(), "hours_total", 1491.0)
}

func TestReplacement_TwoReplacementsAndAHigherNewCounter(t *testing.T) {
	f := newReplacementFixture(t, 520)
	f.log(f.replacement("2010-01-01", 1000, 0))
	// The second new counter is second-hand: it started above the old one's end.
	second := f.log(f.replacement("2012-01-01", 300, 500))
	f.wantNumber(second, "hours_total", 1300.0)
	f.wantNumber(f.log(f.work("2011-01-01", 100)), "hours_total", 1100.0)
	f.wantNumber(f.log(f.work("2013-01-01", 510)), "hours_total", 1310.0)
	f.wantNumber(f.equipment(), "hours_total", 1320.0)
}

func TestReplacement_NoReadingHasNoTotal(t *testing.T) {
	f := newReplacementFixture(t, 1491)
	inv := f.log(map[string]any{"equipment_id": f.eq, "exceptional_label": "Repair", "date": "2020-01-01", "hours_total": 99})
	if _, ok := inv["hours_total"]; ok {
		t.Errorf("an intervention with no reading has hours_total %v", inv["hours_total"])
	}
}

func TestReplacement_RefusedOnCreate(t *testing.T) {
	f := newReplacementFixture(t, 100)
	task := createTaskJSON(t, f.e, map[string]any{"equipment_id": f.eq, "name": "Oil", "hours_interval": 100})

	forTask := f.replacement("2014-05-27", 1434, 0)
	forTask["task_id"] = task["id"]
	delete(forTask, "exceptional_label")
	f.logRefused(forTask, "An hour-meter replacement cannot be for a task")
	f.logRefused(f.replacement("2014-05-27", nil, 0), "An hour-meter replacement needs the old counter's last reading (hours_at)")
	f.logRefused(f.replacement("2014-05-27", 1434, -1), "Hours cannot be negative")
	f.wantInterventions(0)

	f.log(f.replacement("2014-05-27", 1434, 0))
	f.logRefused(f.replacement("2014-05-27", 10, 0), "This equipment already has an hour-meter replacement on that date")
	f.wantInterventions(1)
}

func TestReplacement_NeedsAnEquipmentThatTracksHours(t *testing.T) {
	f := newReplacementFixture(t, 100)
	replacement := f.log(f.replacement("2014-05-27", 1434, 0))
	expectJSON(t, send(t, f.e, http.MethodPut, "/api/equipments/"+itoa(f.eq), map[string]any{"name": "Engine", "tracks_hours": false}), http.StatusOK, "turn off")

	f.logRefused(f.replacement("2016-05-27", 50, 0), "An hour-meter replacement needs an equipment that tracks hours")
	// The one it has stays, can still be edited, and its periods still apply.
	f.edit(replacement, f.replacement("2014-05-27", 1435, 0))
	f.logRefused(f.work("2013-01-01", 1436), "Hours cannot be above 1435 h, the old counter's last reading at the hour-meter replacement of 2014-05-27")
}

func TestReplacement_StaysOneForItsWholeLife(t *testing.T) {
	f := newReplacementFixture(t, 100)
	replacement := f.log(f.replacement("2014-05-27", 1434, 0))
	work := f.log(f.work("2015-01-01", 50))

	f.editRefused(replacement, f.work("2014-05-27", 1434), "meter_start is required for an hour-meter replacement")
	f.editRefused(work, f.replacement("2015-01-01", 50, 0), "Only an hour-meter replacement has a meter_start")

	other := expectJSON(t, send(t, f.e, http.MethodPost, "/api/spaces/my-space/equipments", map[string]any{"name": "Other", "tracks_hours": true, "hours": 10}), http.StatusCreated, "create equipment")
	moved := f.replacement("2014-05-27", 1434, 0)
	moved["equipment_id"] = other["id"]
	f.editRefused(replacement, moved, "An hour-meter replacement cannot be moved to another equipment")

	second := f.log(f.replacement("2016-01-01", 60, 0))
	f.editRefused(second, f.replacement("2014-05-27", 60, 0), "This equipment already has an hour-meter replacement on that date")
	// Saved again on its own date, it is not another one.
	f.edit(second, f.replacement("2016-01-01", 61, 1))
}

func TestReplacement_ReadingsStayInTheirCounterPeriod(t *testing.T) {
	const (
		above1434 = "Hours cannot be above 1434 h, the old counter's last reading at the hour-meter replacement of 2014-05-27"
		below5    = "Hours cannot be below 5 h, the new counter's first reading at the hour-meter replacement of 2014-05-27"
		above900  = "Hours cannot be above 900.5 h, the old counter's last reading at the hour-meter replacement of 2018-01-01"
	)
	f := newReplacementFixture(t, 20)
	f.log(f.replacement("2014-05-27", 1434, 5))
	f.log(f.replacement("2018-01-01", 900.5, 0))

	f.logRefused(f.work("2014-05-26", 1435), above1434)
	f.logRefused(f.work("2014-05-27", 4), below5)
	f.logRefused(f.work("2017-12-31", 901), above900)
	f.log(f.work("2014-05-26", 1434))
	f.log(f.work("2014-05-27", 5))
	f.log(f.work("2017-12-31", 900.5))
	// Only the replacements that bound its period count.
	f.log(f.work("2010-01-01", 1000))
	inv := f.log(f.work("2019-01-01", 1))

	// Moved across a replacement, it is checked against its new period.
	f.editRefused(inv, f.work("2015-01-01", 1), below5)
	f.edit(inv, f.work("2010-02-01", 1))
	// The replacement's own hours_at is a reading of the period it ends.
	f.logRefused(f.replacement("2016-01-01", 4, 0), below5)
}

func TestReplacement_RefusedWhenItLeavesReadingsOutsideTheirPeriod(t *testing.T) {
	f := newReplacementFixture(t, 1491)
	f.log(f.work("2013-01-01", 1300))
	f.log(f.work("2013-06-10", 1380))
	f.logRefused(f.replacement("2014-05-27", 1200, 0), "2 interventions of this equipment have readings outside the counter period this replacement would give them")
	f.logRefused(f.replacement("2014-05-27", 1350, 0), "1 intervention of this equipment has a reading outside the counter period this replacement would give it")
	f.wantInterventions(2)

	first := f.log(f.replacement("2014-05-27", 1434, 0))
	f.log(f.work("2015-01-01", 40))
	f.editRefused(first, f.replacement("2014-05-27", 1434, 41), "1 intervention of this equipment has a reading outside the counter period this replacement would give it")

	// The next replacement's last reading is a reading of this counter too.
	f.log(f.replacement("2016-01-01", 45, 0))
	f.log(f.work("2017-01-01", 690))
	// Moved past the next one, it no longer ends the period of the 690 h
	// reading: the 2020 replacement does, at 680 h.
	third := f.log(f.replacement("2018-01-01", 700, 600))
	f.log(f.work("2019-01-01", 650))
	f.log(f.replacement("2020-01-01", 680, 0))
	f.editRefused(third, f.replacement("2021-01-01", 700, 600), "1 intervention of this equipment has a reading outside the counter period this replacement would give it")
}

func TestReplacement_NeverChangesTheReading(t *testing.T) {
	f := newReplacementFixture(t, 100)
	before := f.equipment()
	replacement := f.log(f.replacement("2014-05-27", 1434, 0))
	f.log(f.work("2013-06-10", 1380)) // the old counter's: higher, and ignored
	f.edit(replacement, f.replacement("2014-05-27", 1500, 200))
	after := f.equipment()
	f.wantNumber(after, "hours", 100.0)
	f.wantNumber(after, "hours_updated_at", before["hours_updated_at"])

	// A reading of the counter in use now raises it as before.
	f.log(f.work("2014-05-27", 250))
	f.wantNumber(f.equipment(), "hours", 250.0)
}

func TestReplacement_HoursRuleCountsInTotalHours(t *testing.T) {
	// Done at 1380 h on the old counter, every 100 h: due at 1480 h total.
	f := newReplacementFixture(t, 16)
	task := createTaskJSON(t, f.e, map[string]any{"equipment_id": f.eq, "name": "Oil", "hours_interval": 100})
	f.log(map[string]any{"task_id": task["id"], "date": "2013-06-10", "hours_at": 1380})
	// Logging on the old counter raised the reading: back to the new one's.
	expectJSON(t, send(t, f.e, http.MethodPut, "/api/equipments/"+itoa(f.eq)+"/hours/correction", map[string]any{"hours": 16}), http.StatusOK, "correct")
	f.log(f.replacement("2014-05-27", 1434, 0))

	got := expectJSON(t, send(t, f.e, http.MethodGet, taskPath(task["id"]), nil), http.StatusOK, "get task")
	f.wantNumber(got, "next_due_hours", 1480.0)
	f.wantNumber(got, "due_in_hours", 30.0)
	f.wantNumber(got, "due_status", "ok")
	f.wantNumber(got, "urgency", 0.7)

	list := send(t, f.e, http.MethodGet, "/api/spaces/my-space/tasks", nil).Body.String()
	if !strings.Contains(list, `"due_in_hours":30`) {
		t.Errorf("the task list does not count in total hours: %s", list)
	}
}

func TestReplacement_OtherEquipmentsAreUntouched(t *testing.T) {
	f := newReplacementFixture(t, 1491)
	other := expectJSON(t, send(t, f.e, http.MethodPost, "/api/spaces/my-space/equipments", map[string]any{"name": "Other", "tracks_hours": true, "hours": 10}), http.StatusCreated, "create equipment")
	f.log(f.replacement("2014-05-27", 1434, 0))
	body := f.work("2013-01-01", 2000)
	body["equipment_id"] = other["id"]
	f.wantNumber(f.log(body), "hours_total", 2000.0)
}
