package logic

import (
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #82: due soon is the last 20% of the interval, 30 days or 10 h at
// most ("Due-soon window" in doc/data-model.md).

// Issue #82: the months rule, at both sides of the start of its window. The
// task was last done on baseline, and today moves.
func TestComputeDueStatusDueSoonWindowMonths(t *testing.T) {
	tests := []struct {
		name     string
		months   int
		baseline string // the due date is months later
		today    string
		wantDays int
		want     string
	}{
		{"1 month of 31 days, just done", 1, "2026-01-01", "2026-01-01", 31, "ok"},
		{"1 month of 31 days, 7 days before", 1, "2026-01-01", "2026-01-25", 7, "ok"},
		{"1 month of 31 days, 6 days before", 1, "2026-01-01", "2026-01-26", 6, "due_soon"},
		{"1 month of 28 days, just done", 1, "2026-02-01", "2026-02-01", 28, "ok"},
		{"1 month of 28 days, 6 days before", 1, "2026-02-01", "2026-02-23", 6, "ok"},
		{"1 month of 28 days, 5 days before", 1, "2026-02-01", "2026-02-24", 5, "due_soon"},
		{"3 months of 92 days, 19 days before", 3, "2026-03-02", "2026-05-14", 19, "ok"},
		{"3 months of 92 days, 18 days before", 3, "2026-03-02", "2026-05-15", 18, "due_soon"},
		{"4 months of 120 days, 25 days before", 4, "2026-01-01", "2026-04-06", 25, "ok"},
		{"4 months of 120 days, 24 days before", 4, "2026-01-01", "2026-04-07", 24, "due_soon"},
		{"5 months of 151 days, 31 days before", 5, "2026-01-01", "2026-05-01", 31, "ok"},
		{"5 months of 151 days, 30 days before", 5, "2026-01-01", "2026-05-02", 30, "due_soon"},
		{"12 months, 31 days before", 12, "2025-06-15", "2026-05-15", 31, "ok"},
		{"12 months, 30 days before", 12, "2025-06-15", "2026-05-16", 30, "due_soon"},
		{"1 month, the day before", 1, "2026-01-01", "2026-01-31", 1, "due_soon"},
		{"1 month, the due date", 1, "2026-01-01", "2026-02-01", 0, "overdue"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := ComputeDueStatus(
				models.Task{MonthsInterval: intPtr(tt.months)},
				models.Equipment{},
				[]models.Intervention{{ID: 1, Date: tt.baseline}},
				mustDay(t, tt.today),
			)
			if got.DueInDays == nil || *got.DueInDays != tt.wantDays {
				t.Fatalf("due in days = %v, want %d: the row is wrong", got.DueInDays, tt.wantDays)
			}
			if got.Status != tt.want {
				t.Errorf("status = %q, want %q", got.Status, tt.want)
			}
		})
	}
}

// Issue #82: the hours rule. The task was last done at 1000 h.
func TestComputeDueStatusDueSoonWindowHours(t *testing.T) {
	tests := []struct {
		name     string
		interval int
		reading  float64
		want     string
	}{
		{"every 10 h, just done", 10, 1000, "ok"},
		{"every 10 h, 2.5 h before", 10, 1007.5, "ok"},
		{"every 10 h, 2 h before", 10, 1008, "due_soon"},
		{"every 5 h, just done", 5, 1000, "ok"},
		{"every 5 h, 1 h before", 5, 1004, "due_soon"},
		{"every 35 h, 7.5 h before", 35, 1027.5, "ok"},
		{"every 35 h, 7 h before", 35, 1028, "due_soon"},
		{"every 50 h, 10.5 h before", 50, 1039.5, "ok"},
		{"every 50 h, 10 h before", 50, 1040, "due_soon"},
		{"every 100 h, 10.5 h before", 100, 1089.5, "ok"},
		{"every 100 h, 10 h before", 100, 1090, "due_soon"},
		{"every 10 h, reached", 10, 1010, "overdue"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := ComputeDueStatus(
				models.Task{HoursInterval: intPtr(tt.interval)},
				models.Equipment{TracksHours: true, Hours: floatPtr(tt.reading)},
				[]models.Intervention{{ID: 1, Date: "2026-01-01", HoursAt: floatPtr(1000)}},
				testNow,
			)
			if got.Status != tt.want {
				t.Errorf("status = %q, want %q", got.Status, tt.want)
			}
		})
	}
}

// mustDay parses a YYYY-MM-DD date.
func mustDay(t *testing.T, date string) time.Time {
	t.Helper()
	day, err := time.Parse(calendarDateLayout, date)
	if err != nil {
		t.Fatal(err)
	}
	return day
}
