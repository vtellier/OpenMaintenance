package tests

import (
	"math"
	"net/http"
	"testing"
)

// Issue #72, slice 4: the two findings of PR #101, through the HTTP API. Both
// came from the intervention date travelling as a timestamp: east of UTC a part
// "fitted on 2026-06-25" was stored as 2026-06-24T22:00Z, and the expiry rule
// compared instants. With plain dates, a date is the same date for everyone.

// Finding 1: a part fitted on its printed expiry date has a shelf life of 0
// days, so it takes the top urgency; it was 1 day, urgency 1.0, east of UTC.
func TestExpiryTask_FittedOnItsExpiryDateTakesTheTopUrgency(t *testing.T) {
	cases := []struct {
		name      string
		fitted    string
		expiry    string
		wantTop   bool
		wantUrgcy float64 // when not wantTop: (today - fitted) / (expiry - fitted)
	}{
		{"fitted on its expiry date, a week ago", day(-7), day(-7), true, 0},
		{"fitted on its expiry date, today", day(0), day(0), true, 0},
		{"fitted one day before its expiry date, a week ago", day(-8), day(-7), false, 8},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			e, h, _ := newTestServer(t)
			useTestClock(h)
			eqID := seedEquipment(t, h)
			task := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/tasks", map[string]any{
				"equipment_id": eqID, "name": "Replace CO2 cartridge", "kind": "expiry",
			}), http.StatusCreated, "create task")

			inv := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/interventions", map[string]any{
				"task_id": task["id"], "date": tc.fitted, "expiry_date": tc.expiry,
			}), http.StatusCreated, "fit the part")
			if inv["date"] != tc.fitted {
				t.Errorf("intervention date = %v, want %v", inv["date"], tc.fitted)
			}

			got := expectJSON(t, send(t, e, http.MethodGet, taskPath(task["id"]), nil), http.StatusOK, "get task")
			if got["due_status"] != "overdue" {
				t.Errorf("due_status = %v, want overdue", got["due_status"])
			}
			urgency, ok := got["urgency"].(float64)
			if !ok {
				t.Fatalf("urgency = %v, want a number", got["urgency"])
			}
			if tc.wantTop && urgency != math.MaxFloat64 {
				t.Errorf("urgency = %v, want the largest double", urgency)
			}
			if !tc.wantTop && urgency != tc.wantUrgcy {
				t.Errorf("urgency = %v, want %v", urgency, tc.wantUrgcy)
			}
		})
	}
}

// Finding 1, ranking: on the same list, the part fitted on its expiry date is
// returned with a higher urgency than one that outlived its shelf life by days.
func TestExpiryTask_FittedOnItsExpiryDateOutranksAnOverrunPart(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	eqID := seedEquipment(t, h)
	urgencyOf := func(name, fitted, expiry string) float64 {
		task := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/tasks", map[string]any{
			"equipment_id": eqID, "name": name, "kind": "expiry",
		}), http.StatusCreated, "create "+name)
		expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/interventions", map[string]any{
			"task_id": task["id"], "date": fitted, "expiry_date": expiry,
		}), http.StatusCreated, "fit "+name)
		got := expectJSON(t, send(t, e, http.MethodGet, taskPath(task["id"]), nil), http.StatusOK, "get "+name)
		return got["urgency"].(float64)
	}
	onTheDate := urgencyOf("On its expiry date", day(-30), day(-30))
	overrun := urgencyOf("One day shelf life", day(-31), day(-30))
	if onTheDate <= overrun {
		t.Errorf("fitted on its expiry date has urgency %v, want more than %v", onTheDate, overrun)
	}
}

// Finding 2: the expiry rule works on dates. A task is overdue from its expiry
// date itself (0 days), due soon the day before (1 day). The server's today is
// the UTC date, as the spec says.
func TestExpiryTask_IsOverdueOnItsDueDateNotBefore(t *testing.T) {
	cases := []struct {
		name       string
		expiry     string
		wantStatus string
		wantDays   float64
	}{
		{"expires tomorrow", day(1), "due_soon", 1},
		{"expires today", day(0), "overdue", 0},
		{"expired yesterday", day(-1), "overdue", -1},
		{"expires in 30 days", day(30), "due_soon", 30},
		{"expires in 31 days", day(31), "ok", 31},
	}
	for _, tc := range cases {
		t.Run(tc.name+", current expiry date", func(t *testing.T) {
			e, h, _ := newTestServer(t)
			useTestClock(h)
			eqID := seedEquipment(t, h)
			task := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/tasks", map[string]any{
				"equipment_id": eqID, "name": "Replace CO2 cartridge", "kind": "expiry", "current_expiry_date": tc.expiry,
			}), http.StatusCreated, "create")
			expectDueOnDate(t, task, tc.expiry, tc.wantStatus, tc.wantDays)
		})
		t.Run(tc.name+", expiry date of the part fitted", func(t *testing.T) {
			e, h, _ := newTestServer(t)
			useTestClock(h)
			eqID := seedEquipment(t, h)
			task := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/tasks", map[string]any{
				"equipment_id": eqID, "name": "Replace CO2 cartridge", "kind": "expiry",
			}), http.StatusCreated, "create")
			expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/interventions", map[string]any{
				"task_id": task["id"], "date": day(-40), "expiry_date": tc.expiry,
			}), http.StatusCreated, "fit the part")
			got := expectJSON(t, send(t, e, http.MethodGet, taskPath(task["id"]), nil), http.StatusOK, "get task")
			expectDueOnDate(t, got, tc.expiry, tc.wantStatus, tc.wantDays)
		})
	}
}

func expectDueOnDate(t *testing.T, task map[string]any, wantDate, wantStatus string, wantDays float64) {
	t.Helper()
	if task["next_due_date"] != wantDate || task["due_status"] != wantStatus || task["due_in_days"] != wantDays {
		t.Errorf("next_due_date = %v, due_status = %v, due_in_days = %v; want %v, %v, %v",
			task["next_due_date"], task["due_status"], task["due_in_days"], wantDate, wantStatus, wantDays)
	}
}
