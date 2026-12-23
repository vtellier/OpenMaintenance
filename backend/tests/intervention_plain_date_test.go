package tests

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// Issue #72, slice 3: an intervention date is a plain YYYY-MM-DD date, in and
// out of the API (doc/data-model.md, "Calendar dates and timestamps").

const (
	dateReason   = "date must be a YYYY-MM-DD date"
	futureReason = "intervention date cannot be in the future"
)

func dateOf(t *testing.T, rec *httptest.ResponseRecorder) string {
	t.Helper()
	var inv struct {
		Date string `json:"date"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &inv); err != nil {
		t.Fatalf("decode intervention: %v (%s)", err, rec.Body.String())
	}
	return inv.Date
}

func datesOf(t *testing.T, rec *httptest.ResponseRecorder) []string {
	t.Helper()
	var list []struct {
		Date string `json:"date"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
		t.Fatalf("decode list: %v (%s)", err, rec.Body.String())
	}
	dates := make([]string, len(list))
	for i, inv := range list {
		dates[i] = inv.Date
	}
	return dates
}

func TestInterventionDate_APlainDateRoundTrips(t *testing.T) {
	f, h := newMeterFixture(t)
	useTestClock(h)
	task := seedTask(t, h, seedHourEquipment(t, h, 100, time.Hour))

	created := f.do(http.MethodPost, "/spaces/my-space/interventions", map[string]any{"task_id": task, "date": "2020-06-25"})
	f.expect(created, http.StatusCreated, "log intervention")
	if got := dateOf(t, created); got != "2020-06-25" {
		t.Errorf("created date = %q, want 2020-06-25", got)
	}
	id := f.createdID(created, "log intervention")

	got := f.do(http.MethodGet, "/interventions/"+itoa(id), nil)
	f.expect(got, http.StatusOK, "get intervention")
	if d := dateOf(t, got); d != "2020-06-25" {
		t.Errorf("read date = %q, want 2020-06-25", d)
	}

	listed := f.do(http.MethodGet, "/spaces/my-space/interventions", nil)
	f.expect(listed, http.StatusOK, "list interventions")
	if dates := datesOf(t, listed); len(dates) != 1 || dates[0] != "2020-06-25" {
		t.Errorf("listed = %v, want [2020-06-25]", dates)
	}

	byTask := f.do(http.MethodGet, "/tasks/"+itoa(task)+"/interventions", nil)
	f.expect(byTask, http.StatusOK, "list a task's interventions")
	if dates := datesOf(t, byTask); len(dates) != 1 || dates[0] != "2020-06-25" {
		t.Errorf("listed by task = %v, want [2020-06-25]", dates)
	}

	edited := f.do(http.MethodPut, "/interventions/"+itoa(id), map[string]any{"task_id": task, "date": "2020-01-02"})
	f.expect(edited, http.StatusOK, "edit intervention")
	if d := dateOf(t, edited); d != "2020-01-02" {
		t.Errorf("edited date = %q, want 2020-01-02", d)
	}
	reread := f.do(http.MethodGet, "/interventions/"+itoa(id), nil)
	if d := dateOf(t, reread); d != "2020-01-02" {
		t.Errorf("read after edit = %q, want 2020-01-02", d)
	}
}

func TestInterventionDate_ANonDateIsRefusedAndStoresNothing(t *testing.T) {
	cases := []struct {
		name string
		body func(task int) map[string]any
	}{
		{"a timestamp", func(task int) map[string]any { return map[string]any{"task_id": task, "date": "2020-06-24T22:00:00Z"} }},
		{"a date with a time", func(task int) map[string]any { return map[string]any{"task_id": task, "date": "2020-06-25 10:00"} }},
		{"an impossible date", func(task int) map[string]any { return map[string]any{"task_id": task, "date": "2026-02-30"} }},
		{"a date without zero padding", func(task int) map[string]any { return map[string]any{"task_id": task, "date": "2020-6-5"} }},
		{"an empty date", func(task int) map[string]any { return map[string]any{"task_id": task, "date": ""} }},
		{"no date", func(task int) map[string]any { return map[string]any{"task_id": task} }},
	}
	for _, c := range cases {
		t.Run("create with "+c.name, func(t *testing.T) {
			f, h := newMeterFixture(t)
			useTestClock(h)
			task := seedTask(t, h, seedHourEquipment(t, h, 100, time.Hour))

			rec := f.do(http.MethodPost, "/spaces/my-space/interventions", c.body(task))

			f.expect(rec, http.StatusBadRequest, "log an intervention")
			if got := errorOf(t, rec); got != dateReason {
				t.Errorf("error = %q, want %q", got, dateReason)
			}
			if list := listInterventions(t, f); len(list) != 0 {
				t.Errorf("interventions = %d, want 0", len(list))
			}
		})
		t.Run("edit with "+c.name, func(t *testing.T) {
			f, h := newMeterFixture(t)
			useTestClock(h)
			task := seedTask(t, h, seedHourEquipment(t, h, 100, time.Hour))
			id := f.createdID(f.do(http.MethodPost, "/spaces/my-space/interventions",
				map[string]any{"task_id": task, "date": "2020-06-25"}), "log intervention")

			rec := f.do(http.MethodPut, "/interventions/"+itoa(id), c.body(task))

			f.expect(rec, http.StatusBadRequest, "edit the intervention")
			if got := errorOf(t, rec); got != dateReason {
				t.Errorf("error = %q, want %q", got, dateReason)
			}
			if list := listInterventions(t, f); len(list) != 1 || list[0].Date != "2020-06-25" {
				t.Errorf("interventions = %+v, want the one dated 2020-06-25", list)
			}
		})
	}
}

// The user's today is never refused: the earliest timezone on Earth, UTC+14,
// is already on tomorrow's date for part of the day in UTC.
func TestInterventionDate_TodayInUTCPlus14IsTheLastAcceptedDay(t *testing.T) {
	zone := time.FixedZone("UTC+14", 14*60*60)
	todayThere := testClock.In(zone).Format(time.DateOnly)
	dayAfter := testClock.In(zone).AddDate(0, 0, 1).Format(time.DateOnly)

	f, h := newMeterFixture(t)
	useTestClock(h)
	task := seedTask(t, h, seedHourEquipment(t, h, 100, time.Hour))

	accepted := f.do(http.MethodPost, "/spaces/my-space/interventions", map[string]any{"task_id": task, "date": todayThere})
	f.expect(accepted, http.StatusCreated, "log an intervention dated today in UTC+14")
	if got := dateOf(t, accepted); got != todayThere {
		t.Errorf("date = %q, want %q", got, todayThere)
	}

	refused := f.do(http.MethodPost, "/spaces/my-space/interventions", map[string]any{"task_id": task, "date": dayAfter})
	f.expect(refused, http.StatusBadRequest, "log an intervention the day after")
	if got := errorOf(t, refused); got != futureReason {
		t.Errorf("error = %q, want %q", got, futureReason)
	}

	id := f.createdID(accepted, "log intervention")
	edited := f.do(http.MethodPut, "/interventions/"+itoa(id), map[string]any{"task_id": task, "date": dayAfter})
	f.expect(edited, http.StatusBadRequest, "edit an intervention to the day after")
	if got := errorOf(t, edited); got != futureReason {
		t.Errorf("error = %q, want %q", got, futureReason)
	}
	if list := listInterventions(t, f); len(list) != 1 || list[0].Date != todayThere {
		t.Errorf("interventions = %+v, want the one dated %q", list, todayThere)
	}
}

// today is the date of an intervention stored directly, as the database
// holds it.
func today() string { return testClock.Format(time.DateOnly) }
