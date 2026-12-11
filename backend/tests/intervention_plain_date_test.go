package tests

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// Issue #72, slice 1: an intervention date is stored as a plain YYYY-MM-DD
// date, while the API still takes and returns a timestamp. The handler
// converts at the edge: the UTC date of the instant in, midnight UTC of the
// date out (doc/data-model.md, "Calendar dates and timestamps").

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

func TestInterventionDate_TheAPIKeepsTheUTCDateOfTheInstant(t *testing.T) {
	cases := []struct {
		name string
		sent string
		want string
	}{
		{"local midnight in UTC+2", "2020-06-24T22:00:00Z", "2020-06-24T00:00:00Z"},
		{"midnight UTC", "2020-06-25T00:00:00Z", "2020-06-25T00:00:00Z"},
		{"late in the day", "2020-06-25T23:30:00Z", "2020-06-25T00:00:00Z"},
		{"written with an offset", "2020-06-25T01:00:00+02:00", "2020-06-24T00:00:00Z"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f, h := newMeterFixture(t)
			task := seedTask(t, h, seedHourEquipment(t, h, 100, time.Hour))

			created := f.do(http.MethodPost, "/spaces/my-space/interventions", map[string]any{"task_id": task, "date": c.sent})
			f.expect(created, http.StatusCreated, "log intervention")
			if got := dateOf(t, created); got != c.want {
				t.Errorf("created date = %q, want %q", got, c.want)
			}
			id := f.createdID(created, "log intervention")

			got := f.do(http.MethodGet, "/interventions/"+itoa(id), nil)
			f.expect(got, http.StatusOK, "get intervention")
			if d := dateOf(t, got); d != c.want {
				t.Errorf("read date = %q, want %q", d, c.want)
			}
			listed := f.do(http.MethodGet, "/spaces/my-space/interventions", nil)
			f.expect(listed, http.StatusOK, "list interventions")
			var list []struct {
				Date string `json:"date"`
			}
			if err := json.Unmarshal(listed.Body.Bytes(), &list); err != nil {
				t.Fatalf("decode list: %v", err)
			}
			if len(list) != 1 || list[0].Date != c.want {
				t.Errorf("listed = %+v, want one intervention dated %q", list, c.want)
			}

			edited := f.do(http.MethodPut, "/interventions/"+itoa(id), map[string]any{"task_id": task, "date": "2020-01-02T22:00:00Z"})
			f.expect(edited, http.StatusOK, "edit intervention")
			if d := dateOf(t, edited); d != "2020-01-02T00:00:00Z" {
				t.Errorf("edited date = %q, want 2020-01-02T00:00:00Z", d)
			}
		})
	}
}

func TestInterventionDate_AFutureInstantIsStillRefused(t *testing.T) {
	f, h := newMeterFixture(t)
	task := seedTask(t, h, seedHourEquipment(t, h, 100, time.Hour))

	rec := f.do(http.MethodPost, "/spaces/my-space/interventions",
		map[string]any{"task_id": task, "date": time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339)})

	f.expect(rec, http.StatusBadRequest, "log an intervention in the future")
	if list := listInterventions(t, f); len(list) != 0 {
		t.Errorf("interventions = %d, want 0", len(list))
	}
}

// today is the date of an intervention stored directly, as the database
// holds it.
func today() string { return time.Now().UTC().Format(time.DateOnly) }
