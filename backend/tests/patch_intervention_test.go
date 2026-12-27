package tests

import (
	"net/http"
	"testing"

	"github.com/labstack/echo/v4"
)

// Issue #374: PATCH /api/interventions/{id} changes the fields it is sent, by
// the rules of PUT, and says when the change leaves the equipment's reading in
// doubt (doc/data-model.md, "Changing some fields" and "Reading in doubt").

type doubtWorld struct {
	t    *testing.T
	e    *echo.Echo
	eq   int
	task int
}

func newDoubtWorld(t *testing.T) *doubtWorld {
	t.Helper()
	e, h, _ := newTestServer(t)
	useTestClock(h)
	w := &doubtWorld{t: t, e: e}
	w.eq = w.add("/api/spaces/my-space/equipments", map[string]any{"name": "Engine", "tracks_hours": true, "hours": 100})
	w.task = w.add("/api/spaces/my-space/tasks", map[string]any{"name": "Oil", "equipment_id": w.eq, "months_interval": 12})
	return w
}

func (w *doubtWorld) add(path string, body map[string]any) int {
	w.t.Helper()
	return int(decode[map[string]any](w.t, send(w.t, w.e, http.MethodPost, path, body), http.StatusCreated)["id"].(float64))
}

// job logs the oil change at this reading.
func (w *doubtWorld) job(date string, hours float64) int {
	w.t.Helper()
	return w.add("/api/spaces/my-space/interventions", map[string]any{"task_id": w.task, "date": date, "hours_at": hours})
}

func (w *doubtWorld) patch(id int, changes map[string]any) map[string]any {
	w.t.Helper()
	return decode[map[string]any](w.t, send(w.t, w.e, http.MethodPatch, "/api/interventions/"+itoa(id), changes), http.StatusOK)
}

func (w *doubtWorld) refused(id int, changes map[string]any, code int, reason string) {
	w.t.Helper()
	rec := send(w.t, w.e, http.MethodPatch, "/api/interventions/"+itoa(id), changes)
	if rec.Code != code || errorOf(w.t, rec) != reason {
		w.t.Errorf("%v: %d %s, want %d %q", changes, rec.Code, rec.Body.String(), code, reason)
	}
}

func (w *doubtWorld) reading() any {
	w.t.Helper()
	return decode[map[string]any](w.t, send(w.t, w.e, http.MethodGet, "/api/equipments/"+itoa(w.eq), nil), http.StatusOK)["hours"]
}

func TestPatchIntervention_ChangesOnlyWhatItSends(t *testing.T) {
	w := newDoubtWorld(t)
	id := w.add("/api/spaces/my-space/interventions", map[string]any{
		"task_id": w.task, "date": day(-3), "hours_at": 90, "location": "Marina", "performed_by": "Me", "comments": "5 L",
	})

	got := w.patch(id, map[string]any{"comments": "6 L"})
	if got["comments"] != "6 L" || got["location"] != "Marina" || got["performed_by"] != "Me" || got["hours_at"] != 90.0 || got["date"] != day(-3) || got["task_id"] != float64(w.task) {
		t.Errorf("one field changed: %v", got)
	}
	got = w.patch(id, map[string]any{"location": "", "hours_at": nil})
	if got["location"] != "" || got["hours_at"] != nil || got["comments"] != "6 L" || got["performed_by"] != "Me" {
		t.Errorf("cleared: %v", got)
	}
	// The rules are those of PUT.
	w.refused(id, map[string]any{"date": ""}, http.StatusBadRequest, "date must be a YYYY-MM-DD date")
	w.refused(id, map[string]any{"date": day(3)}, http.StatusBadRequest, "intervention date cannot be in the future")
	w.refused(id, map[string]any{"meter_start": 0}, http.StatusBadRequest, "Only an hour-meter replacement has a meter_start")
	w.refused(id, map[string]any{"task_id": nil}, http.StatusBadRequest, "exceptional_label is required for exceptional interventions")
	w.refused(id, map[string]any{"expiry_date": day(10)}, http.StatusBadRequest, "expiry_date is only for interventions on expiry tasks")
	w.refused(999999, map[string]any{"comments": "x"}, http.StatusNotFound, "Intervention not found")

	// The task's equipment cannot be said otherwise, and is not dropped.
	other := w.add("/api/spaces/my-space/equipments", map[string]any{"name": "Winch"})
	const taskEquipment = "equipment_id of an intervention on a task is the task's: change task_id instead"
	w.refused(id, map[string]any{"equipment_id": other}, http.StatusBadRequest, taskEquipment)
	w.refused(id, map[string]any{"equipment_id": nil}, http.StatusBadRequest, taskEquipment)
	w.patch(id, map[string]any{"equipment_id": w.eq})
	// A one-off moves by it.
	got = w.patch(id, map[string]any{"task_id": nil, "exceptional_label": "Cleaned"})
	if got["task_id"] != nil || got["exceptional_label"] != "Cleaned" || got["equipment_id"] != float64(w.eq) {
		t.Errorf("made a one-off: %v", got)
	}
	got = w.patch(id, map[string]any{"equipment_id": other})
	if got["equipment_id"] != float64(other) || got["comments"] != "6 L" {
		t.Errorf("moved: %v", got)
	}
	got = w.patch(id, map[string]any{"task_id": w.task, "exceptional_label": ""})
	if got["task_id"] != float64(w.task) || got["exceptional_label"] != nil || got["equipment_id"] != float64(w.eq) {
		t.Errorf("made a job of the task: %v", got)
	}
}

func TestPatchIntervention_SaysWhenTheReadingIsInDoubt(t *testing.T) {
	for _, tt := range []struct {
		name string
		// arrange logs the job at 500 h that is changed, among others.
		arrange func(w *doubtWorld) (int, map[string]any)
		doubt   bool
		reading float64
	}{
		{"lowered", func(w *doubtWorld) (int, map[string]any) {
			return w.job(day(-1), 500), map[string]any{"hours_at": 50}
		}, true, 500},
		{"cleared", func(w *doubtWorld) (int, map[string]any) {
			return w.job(day(-1), 500), map[string]any{"hours_at": nil}
		}, true, 500},
		{"moved to another equipment", func(w *doubtWorld) (int, map[string]any) {
			id := w.job(day(-1), 500)
			other := w.add("/api/spaces/my-space/equipments", map[string]any{"name": "Winch"})
			return id, map[string]any{"task_id": nil, "exceptional_label": "x", "equipment_id": other}
		}, true, 500},
		{"another job has the reading", func(w *doubtWorld) (int, map[string]any) {
			id := w.job(day(-1), 500)
			w.job(day(0), 500)
			return id, map[string]any{"hours_at": 50}
		}, false, 500},
		{"raised", func(w *doubtWorld) (int, map[string]any) {
			return w.job(day(-1), 500), map[string]any{"hours_at": 510}
		}, false, 510},
		{"another field", func(w *doubtWorld) (int, map[string]any) {
			return w.job(day(-1), 500), map[string]any{"comments": "x"}
		}, false, 500},
		{"the reading came from elsewhere", func(w *doubtWorld) (int, map[string]any) {
			id := w.job(day(-1), 500)
			decode[map[string]any](w.t, send(w.t, w.e, http.MethodPut, "/api/equipments/"+itoa(w.eq)+"/hours", map[string]any{"hours": 600}), http.StatusOK)
			return id, map[string]any{"hours_at": 50}
		}, false, 600},
		{"the hour-meter is off", func(w *doubtWorld) (int, map[string]any) {
			id := w.job(day(-1), 500)
			decode[map[string]any](w.t, send(w.t, w.e, http.MethodPatch, "/api/equipments/"+itoa(w.eq), map[string]any{"tracks_hours": false}), http.StatusOK)
			return id, map[string]any{"hours_at": 50}
		}, false, 500},
		{"dated before the replacement of the counter", func(w *doubtWorld) (int, map[string]any) {
			w.add("/api/spaces/my-space/interventions", map[string]any{
				"equipment_id": w.eq, "exceptional_label": "New meter", "date": day(-10), "hours_at": 600, "meter_start": 0,
			})
			decode[map[string]any](w.t, send(w.t, w.e, http.MethodPut, "/api/equipments/"+itoa(w.eq)+"/hours/correction", map[string]any{"hours": 0}), http.StatusOK)
			return w.job(day(-1), 500), map[string]any{"date": day(-20)}
		}, true, 500},
	} {
		t.Run(tt.name, func(t *testing.T) {
			w := newDoubtWorld(t)
			id, changes := tt.arrange(w)
			got := w.patch(id, changes)
			doubt, _ := got["reading_in_doubt"].(map[string]any)
			if (doubt != nil) != tt.doubt {
				t.Errorf("reading_in_doubt = %v, want %v", got["reading_in_doubt"], tt.doubt)
			}
			if doubt != nil && (doubt["equipment_id"] != float64(w.eq) || doubt["hours"] != tt.reading) {
				t.Errorf("reading_in_doubt = %v", doubt)
			}
			// Saying so changes nothing.
			if got := w.reading(); got != tt.reading {
				t.Errorf("hours = %v, want %v", got, tt.reading)
			}
		})
	}
}
