package logic

import (
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #103: a rule that lacks a value only the user can give is incomplete,
// not overdue and not ok ("Incomplete" in doc/data-model.md, ADR 0010). The
// months rule with no date baseline is in TestComputeDueStatusNoInterventionYet,
// the expiry rule with no expiry date in TestComputeDueStatusExpiry.
func TestComputeDueStatusNoReading(t *testing.T) {
	noReading := models.Equipment{TracksHours: true, CreatedAt: equipmentCreatedAt}
	inService := noReading
	inService.CommissionedAt = strPtr("2026-05-01")
	late := noReading
	late.CommissionedAt = strPtr("2025-05-01")
	reading := []string{MissingHoursReading}

	runDueStatusCases(t, []dueStatusCase{
		{
			name:      "hours only, never done",
			now:       testNow,
			task:      hoursTask(100),
			equipment: noReading,
			want:      dueStatusWant{status: "incomplete", missing: reading, nextDueHours: floatPtr(100), trigger: TriggerHours},
		},
		{
			// The reading was cleared, or the intervention came from an import.
			name:      "hours only, done with a reading",
			now:       testNow,
			task:      hoursTask(100),
			equipment: noReading,
			last:      doneAt(midnight(2026, time.March, 1), 500),
			want:      dueStatusWant{status: "incomplete", missing: reading, nextDueHours: floatPtr(600), trigger: TriggerHours},
		},
		{
			// No hours baseline: not one of the three cases, no hours status.
			name:      "hours only, done without a reading",
			now:       testNow,
			task:      hoursTask(100),
			equipment: noReading,
			last:      done(midnight(2026, time.March, 1)),
			want:      dueStatusWant{status: "ok"},
		},
		{
			// Incomplete is worse than ok, so hours drives with no amount; the
			// months fraction is the task's urgency.
			name:      "months ok: hours drives, incomplete",
			now:       testNow,
			task:      bothTask(12, 100),
			equipment: inService,
			want:      dueStatusWant{status: "incomplete", missing: reading, nextDueDate: "2027-05-01", nextDueHours: floatPtr(100), trigger: TriggerHours, dueInDays: intPtr(320), urgency: frac(45, 365)},
		},
		{
			name:      "months due soon: still incomplete",
			now:       testNow,
			task:      bothTask(2, 100),
			equipment: models.Equipment{TracksHours: true, CommissionedAt: strPtr("2026-04-20")},
			want:      dueStatusWant{status: "incomplete", missing: reading, nextDueDate: "2026-06-20", nextDueHours: floatPtr(100), trigger: TriggerHours, dueInDays: intPtr(5), urgency: frac(56, 61)},
		},
		{
			name:      "months overdue: overdue wins, nothing named",
			now:       testNow,
			task:      bothTask(12, 100),
			equipment: late,
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-05-01", nextDueHours: floatPtr(100), trigger: TriggerMonths, dueInDays: intPtr(-45), urgency: frac(410, 365)},
		},
		{
			name:      "an equipment that does not track hours lacks no reading",
			now:       testNow,
			task:      hoursTask(100),
			equipment: noMeter(),
			want:      dueStatusWant{status: "ok"},
		},
	})
}

// Issue #103: incomplete ranks after overdue and before due soon.
func TestStatusRankIncomplete(t *testing.T) {
	order := []string{"", "ok", "due_soon", "incomplete", "overdue"}
	for i := 1; i < len(order); i++ {
		if statusRank(order[i-1]) >= statusRank(order[i]) {
			t.Errorf("%q does not rank below %q", order[i-1], order[i])
		}
	}
}
