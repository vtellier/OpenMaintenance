package tests

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #279: the due status is computed for the client's own date, sent as
// `today` ("Today" in doc/data-model.md, ADR 0013).

// taskRoute is a route that answers tasks, and how to call it with a query.
type taskRoute struct {
	name string
	ok   int
	call func(query string) *httptest.ResponseRecorder
}

// clientTodayServer has a clock stopped at 02:00 UTC on 2026-06-15, and a
// monthly task due that day. In New York it is still the 14th.
func clientTodayServer(t *testing.T) (*echo.Echo, []taskRoute, func() int) {
	t.Helper()
	e, h, _ := newTestServer(t)
	h.Now = func() time.Time { return time.Date(2026, time.June, 15, 2, 0, 0, 0, time.UTC) }
	commissioned := "2026-05-15"
	eq := seedEquipmentWith(t, h, &models.Equipment{Name: "Boat", CommissionedAt: &commissioned})
	body := map[string]any{"equipment_id": eq, "name": "Bilge check", "months_interval": 1}
	id := itoa(int(createTaskJSON(t, e, body)["id"].(float64)))

	count := func() int {
		tasks, err := db.ListTasks(h.DB, openSpace(t, h.DB).ID)
		if err != nil {
			t.Fatalf("ListTasks: %v", err)
		}
		return len(tasks)
	}
	return e, []taskRoute{
		{"the space's list", http.StatusOK, func(q string) *httptest.ResponseRecorder {
			return do(e, http.MethodGet, "/api/spaces/my-space/tasks"+q, nil)
		}},
		{"the equipment's list", http.StatusOK, func(q string) *httptest.ResponseRecorder {
			return do(e, http.MethodGet, "/api/equipments/"+itoa(eq)+"/tasks"+q, nil)
		}},
		{"read", http.StatusOK, func(q string) *httptest.ResponseRecorder {
			return do(e, http.MethodGet, "/api/tasks/"+id+q, nil)
		}},
		{"create", http.StatusCreated, func(q string) *httptest.ResponseRecorder {
			return do(e, http.MethodPost, "/api/spaces/my-space/tasks"+q, body)
		}},
		{"update", http.StatusOK, func(q string) *httptest.ResponseRecorder {
			return do(e, http.MethodPut, "/api/tasks/"+id+q, body)
		}},
	}, count
}

// answeredTask is the task of an answer, or the first of a list.
func answeredTask(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var list []map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err == nil && len(list) > 0 {
		return list[0]
	}
	var task map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &task); err != nil {
		t.Fatalf("decode %s: %v", rec.Body.String(), err)
	}
	return task
}

// Issue #279: every route that answers tasks counts from the client's date.
func TestTaskDueStatus_ClientToday(t *testing.T) {
	tests := []struct {
		name, query, status string
		days                float64
	}{
		{"none sent: the UTC date", "", "overdue", 0},
		{"the UTC date", "?today=2026-06-15", "overdue", 0},
		{"west of UTC, the day before", "?today=2026-06-14", "due_soon", 1},
		{"east of UTC, the day after", "?today=2026-06-16", "overdue", -1},
		{"two days before, a wrong clock: the UTC date", "?today=2026-06-13", "overdue", 0},
		{"two days after, a wrong clock: the UTC date", "?today=2026-06-17", "overdue", 0},
	}
	_, routes, _ := clientTodayServer(t)
	for _, route := range routes {
		for _, tt := range tests {
			t.Run(route.name+", "+tt.name, func(t *testing.T) {
				rec := route.call(tt.query)
				if rec.Code != route.ok {
					t.Fatalf("got %d (%s), want %d", rec.Code, rec.Body.String(), route.ok)
				}
				task := answeredTask(t, rec)
				if task["due_status"] != tt.status || task["due_in_days"] != tt.days {
					t.Errorf("due_status = %v, due_in_days = %v, want %s, %v", task["due_status"], task["due_in_days"], tt.status, tt.days)
				}
			})
		}
	}
}

// Issue #279: a today that is not a date is refused, and nothing is stored.
func TestTaskDueStatus_MalformedClientToday(t *testing.T) {
	_, routes, count := clientTodayServer(t)
	for _, route := range routes {
		for _, query := range []string{"?today=tomorrow", "?today=2026-06-15T00:00:00Z", "?today=2026-02-30", "?today="} {
			t.Run(route.name+" "+query, func(t *testing.T) {
				rec := route.call(query)
				if rec.Code != http.StatusBadRequest || errorOf(t, rec) != "today must be a YYYY-MM-DD date" {
					t.Errorf("got %d (%s), want 400", rec.Code, rec.Body.String())
				}
			})
		}
	}
	if n := count(); n != 1 {
		t.Errorf("%d tasks, want 1: a refused create stored one", n)
	}
}
