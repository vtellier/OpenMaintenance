package logic

import (
	"fmt"
	"math"
	"slices"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Fixed-clock tests for ComputeDueStatus: every rule of the due status
// (Overdue / Due soon / OK, next due date, next due hours, driving trigger,
// days and hours to go, urgency) checked at pinned instants instead of
// whenever the test happens to run.
//
// The cases pin the CURRENT behaviour. Where it is surprising, or the spec in
// doc/data-model.md does not say, the case carries a "Current behaviour:"
// comment. Those are findings, not changes: if one is changed, change the
// case on purpose. The Due status counts calendar dates: "today" is the UTC
// date of now, so only the date of now matters, never its time of day.
//
// Extending: add a field to dueStatusWant, assert it in runDueStatusCases and
// fill it in the tables.

// testNow is the default fixed clock: mid-month and mid-day, so a case only
// sits on a month end or a midnight when it means to.
var testNow = time.Date(2026, time.June, 15, 12, 0, 0, 0, time.UTC)

// at returns an instant in UTC, the location timestamps come back from the
// database in.
func at(year int, month time.Month, day, hour, min int) time.Time {
	return time.Date(year, month, day, hour, min, 0, 0, time.UTC)
}

// midnight returns 00:00 UTC on the given day: an intervention date logged
// from a UTC browser, and any parsed commissioned_at.
func midnight(year int, month time.Month, day int) time.Time {
	return at(year, month, day, 0, 0)
}

// utcMinus4 is a fixed location west of UTC (e.g. US Eastern summer time),
// for the cases where the user's timezone matters.
var utcMinus4 = time.FixedZone("UTC-4", -4*60*60)

func monthsTask(months int) models.Task {
	return models.Task{MonthsInterval: intPtr(months)}
}

func hoursTask(hours int) models.Task {
	return models.Task{HoursInterval: intPtr(hours)}
}

func bothTask(months, hours int) models.Task {
	return models.Task{MonthsInterval: intPtr(months), HoursInterval: intPtr(hours)}
}

// equipmentCreatedAt fills the field only: created_at is never a baseline (#62).
var equipmentCreatedAt = midnight(2020, time.January, 1)

// noMeter is an equipment that does not track hours.
func noMeter() models.Equipment {
	return models.Equipment{CreatedAt: equipmentCreatedAt}
}

// meter is an hour-tracked equipment whose current reading is hours.
func meter(hours float64) models.Equipment {
	return models.Equipment{TracksHours: true, Hours: floatPtr(hours), CreatedAt: equipmentCreatedAt}
}

// day is the YYYY-MM-DD date of an instant in UTC: an intervention's date.
func day(instant time.Time) string {
	return instant.UTC().Format("2006-01-02")
}

// done is a last intervention without an hour reading.
func done(date time.Time) *models.Intervention {
	return &models.Intervention{Date: day(date)}
}

// doneAt is a last intervention with an hour reading.
func doneAt(date time.Time, hours float64) *models.Intervention {
	return &models.Intervention{Date: day(date), HoursAt: floatPtr(hours)}
}

// history is the task's interventions when last is its only one, and none
// when last is nil.
func history(last *models.Intervention) []models.Intervention {
	if last == nil {
		return nil
	}
	return []models.Intervention{*last}
}

type dueStatusWant struct {
	status       string
	nextDueDate  string   // "" when the months rule does not apply
	nextDueHours *float64 // nil when the hours rule does not apply
	trigger      string   // "" when no rule applies
	dueInDays    *int     // nil when the months rule does not apply or has no baseline
	dueInHours   *float64 // nil when the hours rule does not apply
	missing      []string // the values an incomplete task lacks
	urgency      *float64 // nil when no rule gives a fraction (months without a baseline gives none)
}

// frac is an expected urgency: elapsed / interval, in calendar days for the
// months rule and in hours for the hours rule.
func frac(elapsed, interval float64) *float64 {
	return floatPtr(elapsed / interval)
}

type dueStatusCase struct {
	name      string
	now       time.Time
	task      models.Task
	equipment models.Equipment
	last      *models.Intervention
	// earlier are older interventions on the task, in no particular order.
	earlier []*models.Intervention
	want    dueStatusWant
}

func runDueStatusCases(t *testing.T, cases []dueStatusCase) {
	t.Helper()
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if tc.now.IsZero() {
				t.Fatal("case must pin now")
			}

			interventions := history(tc.last)
			for _, inv := range tc.earlier {
				interventions = append(interventions, *inv)
			}

			got := ComputeDueStatus(tc.task, tc.equipment, interventions, tc.now)

			if got.Status != tc.want.status {
				t.Errorf("status = %q, want %q", got.Status, tc.want.status)
			}
			if got.NextDueDate != tc.want.nextDueDate {
				t.Errorf("nextDueDate = %q, want %q", got.NextDueDate, tc.want.nextDueDate)
			}
			if !slices.Equal(got.Missing, tc.want.missing) {
				t.Errorf("missing = %v, want %v", got.Missing, tc.want.missing)
			}
			checkOptionalFloat(t, "nextDueHours", got.NextDueHours, tc.want.nextDueHours)
			if got.Trigger != tc.want.trigger {
				t.Errorf("trigger = %q, want %q", got.Trigger, tc.want.trigger)
			}
			switch {
			case tc.want.dueInDays == nil && got.DueInDays != nil:
				t.Errorf("dueInDays = %d, want nil", *got.DueInDays)
			case tc.want.dueInDays != nil && got.DueInDays == nil:
				t.Errorf("dueInDays = nil, want %d", *tc.want.dueInDays)
			case tc.want.dueInDays != nil && *got.DueInDays != *tc.want.dueInDays:
				t.Errorf("dueInDays = %d, want %d", *got.DueInDays, *tc.want.dueInDays)
			}
			checkOptionalFloat(t, "dueInHours", got.DueInHours, tc.want.dueInHours)
			checkOptionalFloat(t, "urgency", got.Urgency, tc.want.urgency)
		})
	}
}

// checkOptionalFloat compares hour values with a tolerance: they come from
// float subtractions such as 600.5 - 600.4.
func checkOptionalFloat(t *testing.T, name string, got, want *float64) {
	t.Helper()
	switch {
	case want == nil && got != nil:
		t.Errorf("%s = %v, want nil", name, *got)
	case want != nil && got == nil:
		t.Errorf("%s = nil, want %v", name, *want)
	case want != nil && math.Abs(*got-*want) > 1e-9:
		t.Errorf("%s = %v, want %v", name, *got, *want)
	}
}

func TestComputeDueStatusMonthsOnly(t *testing.T) {
	runDueStatusCases(t, []dueStatusCase{
		{
			name:      "ok before the due-soon window",
			now:       testNow,
			task:      monthsTask(6),
			equipment: noMeter(),
			last:      done(midnight(2026, time.March, 1)),
			want:      dueStatusWant{status: "ok", nextDueDate: "2026-09-01", trigger: TriggerMonths, dueInDays: intPtr(78), urgency: frac(106, 184)},
		},
		{
			name:      "due soon inside the 30-day window",
			now:       testNow,
			task:      monthsTask(6),
			equipment: noMeter(),
			last:      done(midnight(2025, time.December, 25)),
			want:      dueStatusWant{status: "due_soon", nextDueDate: "2026-06-25", trigger: TriggerMonths, dueInDays: intPtr(10), urgency: frac(172, 182)},
		},
		{
			name:      "overdue past the due date",
			now:       testNow,
			task:      monthsTask(6),
			equipment: noMeter(),
			last:      done(midnight(2025, time.November, 1)),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-05-01", trigger: TriggerMonths, dueInDays: intPtr(-45), urgency: frac(226, 181)},
		},
		{
			name:      "hour reading plays no part",
			now:       testNow,
			task:      monthsTask(6),
			equipment: meter(5000),
			last:      doneAt(midnight(2026, time.March, 1), 0),
			want:      dueStatusWant{status: "ok", nextDueDate: "2026-09-01", trigger: TriggerMonths, dueInDays: intPtr(78), urgency: frac(106, 184)},
		},
	})
}

func TestComputeDueStatusHoursOnly(t *testing.T) {
	runDueStatusCases(t, []dueStatusCase{
		{
			name:      "ok below the due-soon margin",
			now:       testNow,
			task:      hoursTask(100),
			equipment: meter(520),
			last:      doneAt(midnight(2026, time.March, 1), 500),
			want:      dueStatusWant{status: "ok", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInHours: floatPtr(80), urgency: frac(20, 100)},
		},
		{
			name:      "due soon inside the 10 h margin",
			now:       testNow,
			task:      hoursTask(100),
			equipment: meter(595),
			last:      doneAt(midnight(2026, time.March, 1), 500),
			want:      dueStatusWant{status: "due_soon", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInHours: floatPtr(5), urgency: frac(95, 100)},
		},
		{
			name:      "overdue past the due reading",
			now:       testNow,
			task:      hoursTask(100),
			equipment: meter(650),
			last:      doneAt(midnight(2026, time.March, 1), 500),
			want:      dueStatusWant{status: "overdue", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInHours: floatPtr(-50), urgency: frac(150, 100)},
		},
		{
			name:      "fractional readings",
			now:       testNow,
			task:      hoursTask(100),
			equipment: meter(600.4),
			last:      doneAt(midnight(2026, time.March, 1), 500.5),
			want:      dueStatusWant{status: "due_soon", nextDueHours: floatPtr(600.5), trigger: TriggerHours, dueInHours: floatPtr(0.1), urgency: frac(99.9, 100)},
		},
		{
			name:      "time elapsed plays no part",
			now:       testNow,
			task:      hoursTask(100),
			equipment: meter(520),
			last:      doneAt(midnight(2016, time.January, 1), 500),
			want:      dueStatusWant{status: "ok", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInHours: floatPtr(80), urgency: frac(20, 100)},
		},
		{
			// No reading on the equipment yet: the next due reading is known,
			// but there is nothing to compare it with, so the task is
			// incomplete (#103), with no hours to go.
			name:      "no current reading gives next due hours, incomplete",
			now:       testNow,
			task:      hoursTask(100),
			equipment: models.Equipment{TracksHours: true, CreatedAt: equipmentCreatedAt},
			last:      doneAt(midnight(2026, time.March, 1), 500),
			want:      dueStatusWant{status: "incomplete", missing: []string{MissingHoursReading}, nextDueHours: floatPtr(600), trigger: TriggerHours},
		},
	})
}

// Both intervals: the task is due whenever either condition is met first, so
// the worse of the two statuses wins and both next-due values are returned.
// The rule with the worse status drives the task; on the same status, the one
// further through its interval; months if equally far. Both amounts are
// returned whatever drives, and the urgency is the greater fraction.
func TestComputeDueStatusBothIntervals(t *testing.T) {
	runDueStatusCases(t, []dueStatusCase{
		{
			// Months 106/184 days, hours 20/100 h.
			name:      "both ok, months further through its interval drive",
			now:       testNow,
			task:      bothTask(6, 100),
			equipment: meter(520),
			last:      doneAt(midnight(2026, time.March, 1), 500),
			want:      dueStatusWant{status: "ok", nextDueDate: "2026-09-01", nextDueHours: floatPtr(600), trigger: TriggerMonths, dueInDays: intPtr(78), dueInHours: floatPtr(80), urgency: frac(106, 184)},
		},
		{
			name:      "months due soon, hours ok",
			now:       testNow,
			task:      bothTask(6, 100),
			equipment: meter(520),
			last:      doneAt(midnight(2025, time.December, 25), 500),
			want:      dueStatusWant{status: "due_soon", nextDueDate: "2026-06-25", nextDueHours: floatPtr(600), trigger: TriggerMonths, dueInDays: intPtr(10), dueInHours: floatPtr(80), urgency: frac(172, 182)},
		},
		{
			name:      "hours due soon, months ok",
			now:       testNow,
			task:      bothTask(6, 100),
			equipment: meter(595),
			last:      doneAt(midnight(2026, time.March, 1), 500),
			want:      dueStatusWant{status: "due_soon", nextDueDate: "2026-09-01", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInDays: intPtr(78), dueInHours: floatPtr(5), urgency: frac(95, 100)},
		},
		{
			name:      "months overdue, hours ok",
			now:       testNow,
			task:      bothTask(6, 100),
			equipment: meter(520),
			last:      doneAt(midnight(2025, time.November, 1), 500),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-05-01", nextDueHours: floatPtr(600), trigger: TriggerMonths, dueInDays: intPtr(-45), dueInHours: floatPtr(80), urgency: frac(226, 181)},
		},
		{
			// The next due date is still in the future: the date alone does
			// not tell which trigger drives the status (see #52, #67). The
			// trigger does.
			name:      "hours overdue, months ok",
			now:       testNow,
			task:      bothTask(6, 100),
			equipment: meter(650),
			last:      doneAt(midnight(2026, time.March, 1), 500),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-09-01", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInDays: intPtr(78), dueInHours: floatPtr(-50), urgency: frac(150, 100)},
		},
		{
			name:      "months overdue, hours due soon",
			now:       testNow,
			task:      bothTask(6, 100),
			equipment: meter(595),
			last:      doneAt(midnight(2025, time.November, 1), 500),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-05-01", nextDueHours: floatPtr(600), trigger: TriggerMonths, dueInDays: intPtr(-45), dueInHours: floatPtr(5), urgency: frac(226, 181)},
		},
		{
			name:      "months due soon, hours overdue",
			now:       testNow,
			task:      bothTask(6, 100),
			equipment: meter(650),
			last:      doneAt(midnight(2025, time.December, 25), 500),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-06-25", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInDays: intPtr(10), dueInHours: floatPtr(-50), urgency: frac(150, 100)},
		},
		{
			// Months 172/182 days (0.945), hours 95/100 h (0.95).
			name:      "both due soon, hours further through its interval drive",
			now:       testNow,
			task:      bothTask(6, 100),
			equipment: meter(595),
			last:      doneAt(midnight(2025, time.December, 25), 500),
			want:      dueStatusWant{status: "due_soon", nextDueDate: "2026-06-25", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInDays: intPtr(10), dueInHours: floatPtr(5), urgency: frac(95, 100)},
		},
		{
			// Months 180/181 days (0.994), hours 95/100 h (0.95).
			name:      "both due soon, months further through its interval drive",
			now:       at(2026, time.July, 14, 12, 0),
			task:      bothTask(6, 100),
			equipment: meter(595),
			last:      doneAt(midnight(2026, time.January, 15), 500),
			want:      dueStatusWant{status: "due_soon", nextDueDate: "2026-07-15", nextDueHours: floatPtr(600), trigger: TriggerMonths, dueInDays: intPtr(1), dueInHours: floatPtr(5), urgency: frac(180, 181)},
		},
		{
			// Months 226/181 days (1.25), hours 150/100 h (1.5): 45 days
			// past is more clock time than 50 h, but a smaller share of the
			// interval.
			name:      "both overdue, hours further past its interval drive",
			now:       testNow,
			task:      bothTask(6, 100),
			equipment: meter(650),
			last:      doneAt(midnight(2025, time.November, 1), 500),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-05-01", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInDays: intPtr(-45), dueInHours: floatPtr(-50), urgency: frac(150, 100)},
		},
		{
			// Months 226/181 days (1.25), hours 100/100 h (1).
			name:      "both overdue, months further past its interval drive",
			now:       testNow,
			task:      bothTask(6, 100),
			equipment: meter(600),
			last:      doneAt(midnight(2025, time.November, 1), 500),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-05-01", nextDueHours: floatPtr(600), trigger: TriggerMonths, dueInDays: intPtr(-45), dueInHours: floatPtr(0), urgency: frac(226, 181)},
		},
		{
			// Months 92/184 days, hours 50/100 h: both exactly half-way.
			name:      "both ok and equally far, months drive",
			now:       at(2026, time.June, 1, 12, 0),
			task:      bothTask(6, 100),
			equipment: meter(550),
			last:      doneAt(midnight(2026, time.March, 1), 500),
			want:      dueStatusWant{status: "ok", nextDueDate: "2026-09-01", nextDueHours: floatPtr(600), trigger: TriggerMonths, dueInDays: intPtr(92), dueInHours: floatPtr(50), urgency: frac(1, 2)},
		},
		{
			// The due-soon window has a maximum (30 days, 10 h), whatever the
			// length of the interval. Hours is due soon at 95/100 h and
			// drives; months, on a 10-year interval, is still ok at 3617/3652
			// days but further through it. The urgency is the greater
			// fraction, so it comes from the rule that does not drive. The
			// task still ranks as due soon: the status comes first.
			name:      "hours due soon drive, months ok but further through its interval",
			now:       testNow,
			task:      bothTask(120, 100),
			equipment: meter(595),
			last:      doneAt(midnight(2016, time.July, 20), 500),
			want:      dueStatusWant{status: "due_soon", nextDueDate: "2026-07-20", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInDays: intPtr(35), dueInHours: floatPtr(5), urgency: frac(3617, 3652)},
		},
		{
			// Without a reading the hours rule is incomplete (#103), which is
			// worse than months ok.
			name:      "no current reading, months ok: hours drives, incomplete",
			now:       testNow,
			task:      bothTask(6, 100),
			equipment: models.Equipment{TracksHours: true, CreatedAt: equipmentCreatedAt},
			last:      doneAt(midnight(2026, time.March, 1), 500),
			want:      dueStatusWant{status: "incomplete", missing: []string{MissingHoursReading}, nextDueDate: "2026-09-01", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInDays: intPtr(78), urgency: frac(106, 184)},
		},
	})
}

// No intervention yet: the date baseline is commissioned_at when set and
// valid; otherwise there is none and a time-based interval is overdue (see
// #59 / #62). The hours baseline is 0.
func TestComputeDueStatusNoInterventionYet(t *testing.T) {
	runDueStatusCases(t, []dueStatusCase{
		{
			name: "months counted from commissioned_at",
			now:  testNow,
			task: monthsTask(6),
			equipment: models.Equipment{
				CommissionedAt: strPtr("2025-12-01"),
				CreatedAt:      at(2026, time.June, 1, 10, 0),
			},
			want: dueStatusWant{status: "overdue", nextDueDate: "2026-06-01", trigger: TriggerMonths, dueInDays: intPtr(-14), urgency: frac(196, 182)},
		},
		{
			// Per #62: equipment.created_at is never a baseline, however recent.
			// With no intervention and no commissioned_at there is nothing to
			// count from, so the task is incomplete (#103) and no next due date
			// is given.
			name: "no commissioned_at: incomplete, no next due date, created_at ignored",
			now:  testNow,
			task: monthsTask(6),
			equipment: models.Equipment{
				CreatedAt: at(2026, time.June, 1, 10, 0),
			},
			want: dueStatusWant{status: "incomplete", missing: []string{MissingDateBaseline}, trigger: TriggerMonths},
		},
		{
			name: "malformed commissioned_at is no baseline either",
			now:  testNow,
			task: monthsTask(6),
			equipment: models.Equipment{
				CommissionedAt: strPtr("15/01/2026"),
				CreatedAt:      at(2026, time.June, 1, 10, 0),
			},
			want: dueStatusWant{status: "incomplete", missing: []string{MissingDateBaseline}, trigger: TriggerMonths},
		},
		{
			// The missing date baseline only affects the months rule: the hours
			// rule still reports its next due hours, its amount and its
			// fraction, which is then the task's urgency. The task is
			// incomplete because of the months rule (the hours rule is ok).
			name: "both intervals, no date baseline, hours ok: months drives, incomplete, no amount",
			now:  testNow,
			task: bothTask(6, 100),
			equipment: models.Equipment{
				TracksHours: true,
				Hours:       floatPtr(10),
				CreatedAt:   at(2026, time.June, 1, 10, 0),
			},
			want: dueStatusWant{status: "incomplete", missing: []string{MissingDateBaseline}, nextDueHours: floatPtr(100), trigger: TriggerMonths, dueInHours: floatPtr(90), urgency: frac(10, 100)},
		},
		{
			// An overdue hours rule is worse than the incomplete months rule:
			// the task is overdue, and says nothing about what is missing.
			name: "both intervals, no date baseline, hours overdue: hours drives",
			now:  testNow,
			task: bothTask(6, 100),
			equipment: models.Equipment{
				TracksHours: true,
				Hours:       floatPtr(130),
				CreatedAt:   at(2026, time.June, 1, 10, 0),
			},
			want: dueStatusWant{status: "overdue", nextDueHours: floatPtr(100), trigger: TriggerHours, dueInHours: floatPtr(-30), urgency: frac(130, 100)},
		},
		{
			// Hours only due soon is a better status than the months incomplete.
			name: "both intervals, no date baseline, hours due soon: months drives",
			now:  testNow,
			task: bothTask(6, 100),
			equipment: models.Equipment{
				TracksHours: true,
				Hours:       floatPtr(95),
				CreatedAt:   at(2026, time.June, 1, 10, 0),
			},
			want: dueStatusWant{status: "incomplete", missing: []string{MissingDateBaseline}, nextDueHours: floatPtr(100), trigger: TriggerMonths, dueInHours: floatPtr(5), urgency: frac(95, 100)},
		},
		{
			// The hours rule has no reading to compare, so both rules are
			// incomplete: months drives, and both values are named.
			name: "both intervals, no date baseline, no hours reading: months drives",
			now:  testNow,
			task: bothTask(6, 100),
			equipment: models.Equipment{
				TracksHours: true,
				CreatedAt:   at(2026, time.June, 1, 10, 0),
			},
			want: dueStatusWant{status: "incomplete", missing: []string{MissingDateBaseline, MissingHoursReading}, nextDueHours: floatPtr(100), trigger: TriggerMonths},
		},
		{
			name:      "hours counted from zero",
			now:       testNow,
			task:      hoursTask(100),
			equipment: meter(95),
			want:      dueStatusWant{status: "due_soon", nextDueHours: floatPtr(100), trigger: TriggerHours, dueInHours: floatPtr(5), urgency: frac(95, 100)},
		},
		{
			// Per spec: never performed means counted from 0, not from the
			// reading when the task was added.
			name:      "hours counted from zero even on a meter that already ran",
			now:       testNow,
			task:      hoursTask(100),
			equipment: meter(1200),
			want:      dueStatusWant{status: "overdue", nextDueHours: floatPtr(100), trigger: TriggerHours, dueInHours: floatPtr(-1100), urgency: frac(1200, 100)},
		},
		{
			name: "both intervals, hours drive",
			now:  testNow,
			task: bothTask(6, 100),
			equipment: models.Equipment{
				TracksHours:    true,
				Hours:          floatPtr(150),
				CommissionedAt: strPtr("2026-05-01"),
				CreatedAt:      at(2026, time.June, 1, 10, 0),
			},
			want: dueStatusWant{status: "overdue", nextDueDate: "2026-11-01", nextDueHours: floatPtr(100), trigger: TriggerHours, dueInDays: intPtr(139), dueInHours: floatPtr(-50), urgency: frac(150, 100)},
		},
	})
}

// The last intervention has a date but no hour reading (issue #81).
func TestComputeDueStatusInterventionWithoutHourReading(t *testing.T) {
	runDueStatusCases(t, []dueStatusCase{
		{
			name:      "months counted from its date",
			now:       testNow,
			task:      monthsTask(6),
			equipment: noMeter(),
			last:      done(midnight(2026, time.March, 1)),
			want:      dueStatusWant{status: "ok", nextDueDate: "2026-09-01", trigger: TriggerMonths, dueInDays: intPtr(78), urgency: frac(106, 184)},
		},
		{
			// The hours baseline skips the reading-less intervention and takes
			// the most recent reading (issue #81).
			name:      "hours counted from the latest reading",
			now:       testNow,
			task:      hoursTask(100),
			equipment: meter(1200),
			last:      done(midnight(2026, time.June, 1)),
			earlier:   []*models.Intervention{doneAt(midnight(2026, time.March, 1), 1150), doneAt(midnight(2026, time.January, 1), 1000)},
			want:      dueStatusWant{status: "ok", nextDueHours: floatPtr(1250), trigger: TriggerHours, dueInHours: floatPtr(50), urgency: frac(50, 100)},
		},
		{
			// Dates from the latest intervention, hours from the latest
			// reading: months 14/183 elapsed, hours 50/100, so hours drives.
			name:      "both intervals, date from the latest, hours from the latest reading",
			now:       testNow,
			task:      bothTask(6, 100),
			equipment: meter(1200),
			last:      done(midnight(2026, time.June, 1)),
			earlier:   []*models.Intervention{doneAt(midnight(2026, time.March, 1), 1150)},
			want:      dueStatusWant{status: "ok", nextDueDate: "2026-12-01", nextDueHours: floatPtr(1250), trigger: TriggerHours, dueInDays: intPtr(169), dueInHours: floatPtr(50), urgency: frac(50, 100)},
		},
		{
			// Performed, never with a reading: no hours baseline, so the hours
			// rule gives nothing and the task is ok until a reading is logged.
			name:      "hours never read: no hours baseline",
			now:       testNow,
			task:      hoursTask(100),
			equipment: meter(1200),
			last:      done(midnight(2026, time.June, 1)),
			want:      dueStatusWant{status: "ok"},
		},
		{
			// Same, the months rule alone decides.
			name:      "both intervals, hours never read: months decides",
			now:       testNow,
			task:      bothTask(6, 100),
			equipment: meter(1200),
			last:      done(midnight(2026, time.June, 1)),
			want:      dueStatusWant{status: "ok", nextDueDate: "2026-12-01", trigger: TriggerMonths, dueInDays: intPtr(169), urgency: frac(14, 183)},
		},
	})
}

// The hours rule only applies when the equipment tracks hours, whatever the
// task and the readings say.
func TestComputeDueStatusEquipmentNotTrackingHours(t *testing.T) {
	notTracking := models.Equipment{TracksHours: false, Hours: floatPtr(9000), CreatedAt: equipmentCreatedAt}

	runDueStatusCases(t, []dueStatusCase{
		{
			name:      "hours-only task has nothing due",
			now:       testNow,
			task:      hoursTask(100),
			equipment: notTracking,
			last:      doneAt(midnight(2026, time.March, 1), 0),
			want:      dueStatusWant{status: "ok"},
		},
		{
			name:      "both intervals, only months counts (ok)",
			now:       testNow,
			task:      bothTask(6, 100),
			equipment: notTracking,
			last:      doneAt(midnight(2026, time.March, 1), 0),
			want:      dueStatusWant{status: "ok", nextDueDate: "2026-09-01", trigger: TriggerMonths, dueInDays: intPtr(78), urgency: frac(106, 184)},
		},
		{
			name:      "both intervals, only months counts (overdue)",
			now:       testNow,
			task:      bothTask(6, 100),
			equipment: notTracking,
			last:      doneAt(midnight(2025, time.November, 1), 0),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-05-01", trigger: TriggerMonths, dueInDays: intPtr(-45), urgency: frac(226, 181)},
		},
		{
			// The API rejects a task without any interval; pinned anyway.
			name:      "task without any interval has nothing due",
			now:       testNow,
			task:      models.Task{},
			equipment: notTracking,
			last:      done(midnight(2016, time.January, 1)),
			want:      dueStatusWant{status: "ok"},
		},
	})
}

// Dates around the months rule. Baseline 2026-01-15, every 6 months: due
// 2026-07-15, the due-soon window opens 30 days before, on 2026-06-15. The
// time of day never matters: the first and the last instant of a UTC date
// give the same result.
func TestComputeDueStatusMonthsBoundaries(t *testing.T) {
	task := monthsTask(6)
	last := done(midnight(2026, time.January, 15))
	due := midnight(2026, time.July, 15)
	windowOpens := midnight(2026, time.June, 15)

	runDueStatusCases(t, []dueStatusCase{
		{
			name:      "just before the due-soon window",
			now:       windowOpens.Add(-time.Nanosecond),
			task:      task,
			equipment: noMeter(),
			last:      last,
			want:      dueStatusWant{status: "ok", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(31), urgency: frac(150, 181)},
		},
		{
			// 30 days to go is due soon, whatever the time of day.
			name:      "first instant of the due-soon window",
			now:       windowOpens,
			task:      task,
			equipment: noMeter(),
			last:      last,
			want:      dueStatusWant{status: "due_soon", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(30), urgency: frac(151, 181)},
		},
		{
			name:      "just inside the due-soon window",
			now:       windowOpens.Add(time.Nanosecond),
			task:      task,
			equipment: noMeter(),
			last:      last,
			want:      dueStatusWant{status: "due_soon", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(30), urgency: frac(151, 181)},
		},
		{
			// A task is overdue from the first moment of its due date, like
			// the hours rule on reaching the due reading.
			name:      "on the due date: overdue, 0 days",
			now:       due,
			task:      task,
			equipment: noMeter(),
			last:      last,
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(0), urgency: frac(181, 181)},
		},
		{
			name:      "just past the start of the due date",
			now:       due.Add(time.Nanosecond),
			task:      task,
			equipment: noMeter(),
			last:      last,
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(0), urgency: frac(181, 181)},
		},
		{
			name:      "midday on the next due date",
			now:       at(2026, time.July, 15, 12, 0),
			task:      task,
			equipment: noMeter(),
			last:      last,
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(0), urgency: frac(181, 181)},
		},
		{
			// Same instant as "on the due date", read in UTC+14: today is the
			// UTC date of now, not the date in now's location (the 15th at
			// 14:00 there).
			name:      "now in another location",
			now:       due.In(time.FixedZone("UTC+14", 14*60*60)),
			task:      task,
			equipment: noMeter(),
			last:      last,
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(0), urgency: frac(181, 181)},
		},
		{
			// 2026-07-15 00:30 in UTC+14 is 2026-07-14 10:30 UTC: still the
			// 14th for the server.
			name:      "now in UTC+14 just after midnight on the due date",
			now:       time.Date(2026, time.July, 15, 0, 30, 0, 0, time.FixedZone("UTC+14", 14*60*60)),
			task:      task,
			equipment: noMeter(),
			last:      last,
			want:      dueStatusWant{status: "due_soon", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(1), urgency: frac(180, 181)},
		},
		{
			// The margin is 30 days, not one month: due 2026-08-10, so the
			// window opens 2026-07-11, and 2026-07-10 is still ok.
			name:      "margin is 30 days, not one month",
			now:       at(2026, time.July, 10, 12, 0),
			task:      task,
			equipment: noMeter(),
			last:      done(midnight(2026, time.February, 10)),
			want:      dueStatusWant{status: "ok", nextDueDate: "2026-08-10", trigger: TriggerMonths, dueInDays: intPtr(31), urgency: frac(150, 181)},
		},
		{
			// Issue #82: the window is 20% of the interval, so a short one is
			// not due soon as soon as it is done, even after a February
			// baseline (28 days).
			name:      "1-month task ok right after being done in February",
			now:       at(2026, time.February, 1, 12, 0),
			task:      monthsTask(1),
			equipment: noMeter(),
			last:      done(midnight(2026, time.February, 1)),
			want:      dueStatusWant{status: "ok", nextDueDate: "2026-03-01", trigger: TriggerMonths, dueInDays: intPtr(28), urgency: frac(0, 28)},
		},
		{
			name:      "1-month task ok on the day it is done in a 31-day month",
			now:       at(2026, time.January, 1, 12, 0),
			task:      monthsTask(1),
			equipment: noMeter(),
			last:      done(midnight(2026, time.January, 1)),
			want:      dueStatusWant{status: "ok", nextDueDate: "2026-02-01", trigger: TriggerMonths, dueInDays: intPtr(31), urgency: frac(0, 31)},
		},
		{
			name:      "1-month task ok the day after it is done in a 31-day month",
			now:       at(2026, time.January, 2, 12, 0),
			task:      monthsTask(1),
			equipment: noMeter(),
			last:      done(midnight(2026, time.January, 1)),
			want:      dueStatusWant{status: "ok", nextDueDate: "2026-02-01", trigger: TriggerMonths, dueInDays: intPtr(30), urgency: frac(1, 31)},
		},
		{
			// commissioned_at is a plain calendar date, like an intervention's
			// date, so the task turns overdue on 00:00 UTC of its due date.
			name:      "commissioned_at baseline, last instant before the due date",
			now:       due.Add(-time.Nanosecond),
			task:      task,
			equipment: models.Equipment{CommissionedAt: strPtr("2026-01-15"), CreatedAt: equipmentCreatedAt},
			want:      dueStatusWant{status: "due_soon", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(1), urgency: frac(180, 181)},
		},
		{
			name:      "commissioned_at baseline, just after the start of the due date",
			now:       due.Add(time.Nanosecond),
			task:      task,
			equipment: models.Equipment{CommissionedAt: strPtr("2026-01-15"), CreatedAt: equipmentCreatedAt},
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(0), urgency: frac(181, 181)},
		},
		{
			// An intervention dated 2026-01-15 is that day whatever the
			// timezone it was picked in: the next due date is 2026-07-15, not
			// one day early (#72; the instant stored before schema 14 was
			// 2026-01-14 22:00 UTC from UTC+2).
			name:      "intervention picked east of UTC",
			now:       testNow,
			task:      task,
			equipment: noMeter(),
			last:      done(midnight(2026, time.January, 15)),
			want:      dueStatusWant{status: "due_soon", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(30), urgency: frac(151, 181)},
		},
		{
			// Current behaviour, documented limit of the UTC today (ADR 0009,
			// open question): the server's today is the UTC date, so for a
			// user in UTC-4 the task turns overdue at 20:00 local time the
			// evening before the date shown as next due. The days are
			// counted on the UTC calendar too: 0, although it is still the
			// 14th for that user.
			name: "commissioned_at baseline, evening before the due date in UTC-4",
			now:  time.Date(2026, time.July, 14, 20, 30, 0, 0, utcMinus4),
			task: task,
			equipment: models.Equipment{
				CommissionedAt: strPtr("2026-01-15"),
				CreatedAt:      equipmentCreatedAt,
			},
			want: dueStatusWant{status: "overdue", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(0), urgency: frac(181, 181)},
		},
		{
			// The same limit for a date logged as an intervention: the same
			// status as with commissioned_at on that evening (before schema
			// 14 it was stored as 04:00 UTC from UTC-4, and the task was
			// still only due soon).
			name:      "intervention baseline, evening before the due date in UTC-4",
			now:       time.Date(2026, time.July, 14, 20, 30, 0, 0, utcMinus4),
			task:      task,
			equipment: noMeter(),
			last:      done(midnight(2026, time.January, 15)),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(0), urgency: frac(181, 181)},
		},
	})
}

// The status follows due_in_days, for the months rule and the expiry rule
// alike: overdue at 0 or less, due soon from 1 to 30, ok from 31, for a yearly
// interval (due_soon_window_test.go has the shorter windows of #82). Today is
// 2026-06-15; the due date is today plus the days to go.
func TestComputeDueStatusFollowsDueInDays(t *testing.T) {
	rules := []struct {
		name string
		// task, equipment and last give a task due on dueDate.
		build func(dueDate string) (models.Task, models.Equipment, *models.Intervention)
	}{
		{"months rule", func(dueDate string) (models.Task, models.Equipment, *models.Intervention) {
			// Commissioned a year before the due date, every year.
			due, _ := time.Parse(calendarDateLayout, dueDate)
			return monthsTask(12), models.Equipment{CommissionedAt: strPtr(day(due.AddDate(-1, 0, 0))), CreatedAt: equipmentCreatedAt}, nil
		}},
		{"expiry rule", func(dueDate string) (models.Task, models.Equipment, *models.Intervention) {
			return expiryTask(dueDate), noMeter(), nil
		}},
	}
	days := []struct {
		daysToGo int
		dueDate  string
		status   string
	}{
		{31, "2026-07-16", "ok"},
		{30, "2026-07-15", "due_soon"},
		{1, "2026-06-16", "due_soon"},
		{0, "2026-06-15", "overdue"},
		{-1, "2026-06-14", "overdue"},
	}
	for _, rule := range rules {
		for _, d := range days {
			t.Run(fmt.Sprintf("%s, %d days to go", rule.name, d.daysToGo), func(t *testing.T) {
				task, equipment, last := rule.build(d.dueDate)
				got := ComputeDueStatus(task, equipment, history(last), testNow)
				if got.NextDueDate != d.dueDate {
					t.Fatalf("nextDueDate = %q, want %q", got.NextDueDate, d.dueDate)
				}
				if got.DueInDays == nil || *got.DueInDays != d.daysToGo {
					t.Errorf("dueInDays = %v, want %d", got.DueInDays, d.daysToGo)
				}
				if got.Status != d.status {
					t.Errorf("status = %q, want %q", got.Status, d.status)
				}
			})
		}
	}
}

// Days to go count calendar dates, not 24-hour periods: the next due date
// minus today's date, which is the UTC date of now. Due 2026-07-15.
func TestComputeDueStatusDaysAreCalendarDays(t *testing.T) {
	task := monthsTask(6)
	last := done(midnight(2026, time.January, 15))

	runDueStatusCases(t, []dueStatusCase{
		{
			name:      "first instant of the day before",
			now:       midnight(2026, time.July, 14),
			task:      task,
			equipment: noMeter(),
			last:      last,
			want:      dueStatusWant{status: "due_soon", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(1), urgency: frac(180, 181)},
		},
		{
			name:      "last instant of the day before",
			now:       midnight(2026, time.July, 15).Add(-time.Nanosecond),
			task:      task,
			equipment: noMeter(),
			last:      last,
			want:      dueStatusWant{status: "due_soon", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(1), urgency: frac(180, 181)},
		},
		{
			name:      "last instant of the due date",
			now:       midnight(2026, time.July, 16).Add(-time.Nanosecond),
			task:      task,
			equipment: noMeter(),
			last:      last,
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(0), urgency: frac(181, 181)},
		},
		{
			name:      "first instant of the day after",
			now:       midnight(2026, time.July, 16),
			task:      task,
			equipment: noMeter(),
			last:      last,
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(-1), urgency: frac(182, 181)},
		},
		{
			// Same instant as "first instant of the day after", read in UTC-4,
			// where it is still the 15th. Today is the UTC date of now, not
			// the date in now's location.
			name:      "now in a location west of UTC",
			now:       midnight(2026, time.July, 16).In(utcMinus4),
			task:      task,
			equipment: noMeter(),
			last:      last,
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-07-15", trigger: TriggerMonths, dueInDays: intPtr(-1), urgency: frac(182, 181)},
		},
		{
			name:      "a year ahead across a leap day",
			now:       at(2027, time.March, 1, 12, 0),
			task:      monthsTask(12),
			equipment: noMeter(),
			last:      done(midnight(2027, time.March, 1)),
			want:      dueStatusWant{status: "ok", nextDueDate: "2028-03-01", trigger: TriggerMonths, dueInDays: intPtr(366), urgency: frac(0, 366)},
		},
		{
			name:      "years past",
			now:       testNow,
			task:      task,
			equipment: noMeter(),
			last:      done(midnight(2016, time.June, 15)),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2016-12-15", trigger: TriggerMonths, dueInDays: intPtr(-3469), urgency: frac(3652, 183)},
		},
	})
}

// Month arithmetic clamps a day that does not exist in the target month to
// its last day, instead of rolling over into the next month (#80).
func TestComputeDueStatusMonthEndArithmetic(t *testing.T) {
	runDueStatusCases(t, []dueStatusCase{
		{
			// "Feb 31" does not exist: clamped to the month's last day, not
			// rolled over to Mar 3 (#80). So it is already overdue on Mar 1.
			name:      "Jan 31 + 1 month is Feb 28",
			now:       at(2026, time.March, 1, 12, 0),
			task:      monthsTask(1),
			equipment: noMeter(),
			last:      done(midnight(2026, time.January, 31)),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-02-28", trigger: TriggerMonths, dueInDays: intPtr(-1), urgency: frac(29, 28)},
		},
		{
			name:      "Jan 31 + 1 month in a leap year is Feb 29",
			now:       at(2028, time.March, 1, 12, 0),
			task:      monthsTask(1),
			equipment: noMeter(),
			last:      done(midnight(2028, time.January, 31)),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2028-02-29", trigger: TriggerMonths, dueInDays: intPtr(-1), urgency: frac(30, 29)},
		},
		{
			name:      "Aug 31 + 6 months is Feb 28",
			now:       at(2026, time.March, 2, 12, 0),
			task:      monthsTask(6),
			equipment: noMeter(),
			last:      done(midnight(2025, time.August, 31)),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-02-28", trigger: TriggerMonths, dueInDays: intPtr(-2), urgency: frac(183, 181)},
		},
		{
			name:      "Mar 31 + 6 months is Sep 30",
			now:       testNow,
			task:      monthsTask(6),
			equipment: noMeter(),
			last:      done(midnight(2026, time.March, 31)),
			want:      dueStatusWant{status: "ok", nextDueDate: "2026-09-30", trigger: TriggerMonths, dueInDays: intPtr(107), urgency: frac(76, 183)},
		},
		{
			name:      "Feb 29 + 12 months is Feb 28",
			now:       at(2028, time.June, 1, 0, 0),
			task:      monthsTask(12),
			equipment: noMeter(),
			last:      done(midnight(2028, time.February, 29)),
			want:      dueStatusWant{status: "ok", nextDueDate: "2029-02-28", trigger: TriggerMonths, dueInDays: intPtr(272), urgency: frac(93, 365)},
		},
		{
			name:      "Jan 31 + 12 months is Jan 31",
			now:       testNow,
			task:      monthsTask(12),
			equipment: noMeter(),
			last:      done(midnight(2026, time.January, 31)),
			want:      dueStatusWant{status: "ok", nextDueDate: "2027-01-31", trigger: TriggerMonths, dueInDays: intPtr(230), urgency: frac(135, 365)},
		},
		{
			// The last day of February maps to the 28th, not to the month end.
			name:      "Feb 28 + 6 months is Aug 28",
			now:       testNow,
			task:      monthsTask(6),
			equipment: noMeter(),
			last:      done(midnight(2026, time.February, 28)),
			want:      dueStatusWant{status: "ok", nextDueDate: "2026-08-28", trigger: TriggerMonths, dueInDays: intPtr(74), urgency: frac(107, 181)},
		},
	})
}

// Exact readings around the hours rule. Last done at 500 h, every 100 h: due
// at 600 h, due-soon margin opens 10 h before, at 590 h.
func TestComputeDueStatusHoursBoundaries(t *testing.T) {
	task := hoursTask(100)
	last := doneAt(midnight(2026, time.March, 1), 500)

	runDueStatusCases(t, []dueStatusCase{
		{
			name:      "just below the due-soon margin",
			now:       testNow,
			task:      task,
			equipment: meter(589.99),
			last:      last,
			want:      dueStatusWant{status: "ok", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInHours: floatPtr(10.01), urgency: frac(89.99, 100)},
		},
		{
			name:      "exactly at the due-soon margin",
			now:       testNow,
			task:      task,
			equipment: meter(590),
			last:      last,
			want:      dueStatusWant{status: "due_soon", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInHours: floatPtr(10), urgency: frac(90, 100)},
		},
		{
			name:      "just below the due reading",
			now:       testNow,
			task:      task,
			equipment: meter(599.99),
			last:      last,
			want:      dueStatusWant{status: "due_soon", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInHours: floatPtr(0.01), urgency: frac(99.99, 100)},
		},
		{
			// Reaching the due reading is overdue (compare "exactly at the due
			// instant" for the months rule, which is only due soon). Hours to
			// go are 0, the sign of an overdue amount being <= 0.
			name:      "exactly at the due reading",
			now:       testNow,
			task:      task,
			equipment: meter(600),
			last:      last,
			want:      dueStatusWant{status: "overdue", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInHours: floatPtr(0), urgency: frac(100, 100)},
		},
		{
			name:      "just past the due reading",
			now:       testNow,
			task:      task,
			equipment: meter(600.01),
			last:      last,
			want:      dueStatusWant{status: "overdue", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInHours: floatPtr(-0.01), urgency: frac(100.01, 100)},
		},
		{
			// Issue #82: the window is 20% of the interval, 2 h here.
			name:      "10 h interval is ok right after being done",
			now:       testNow,
			task:      hoursTask(10),
			equipment: meter(500),
			last:      last,
			want:      dueStatusWant{status: "ok", nextDueHours: floatPtr(510), trigger: TriggerHours, dueInHours: floatPtr(10), urgency: frac(0, 10)},
		},
		{
			name:      "11 h interval is ok right after being done",
			now:       testNow,
			task:      hoursTask(11),
			equipment: meter(500),
			last:      last,
			want:      dueStatusWant{status: "ok", nextDueHours: floatPtr(511), trigger: TriggerHours, dueInHours: floatPtr(11), urgency: frac(0, 11)},
		},
	})
}

// Urgency edge cases: the fraction of the interval elapsed is not clamped, and
// a rule whose interval is not positive gives none. The task form requires
// intervals of at least 1, the API does not.
func TestComputeDueStatusUrgencyEdges(t *testing.T) {
	runDueStatusCases(t, []dueStatusCase{
		{
			// Commissioned a month from now: due 2027-01-15, 184 days after
			// it, and today is 30 days before it.
			name: "baseline ahead of today gives a negative fraction",
			now:  testNow,
			task: monthsTask(6),
			equipment: models.Equipment{
				CommissionedAt: strPtr("2026-07-15"),
				CreatedAt:      equipmentCreatedAt,
			},
			want: dueStatusWant{status: "ok", nextDueDate: "2027-01-15", trigger: TriggerMonths, dueInDays: intPtr(214), urgency: frac(-30, 184)},
		},
		{
			name:      "zero hours interval gives no fraction",
			now:       testNow,
			task:      hoursTask(0),
			equipment: meter(550),
			last:      doneAt(midnight(2026, time.March, 1), 500),
			want:      dueStatusWant{status: "overdue", nextDueHours: floatPtr(500), trigger: TriggerHours, dueInHours: floatPtr(-50)},
		},
		{
			name:      "zero months interval gives no fraction",
			now:       testNow,
			task:      monthsTask(0),
			equipment: noMeter(),
			last:      done(midnight(2026, time.March, 1)),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-03-01", trigger: TriggerMonths, dueInDays: intPtr(-106)},
		},
		{
			// Both overdue; only months gives a fraction, so it drives and
			// sets the urgency.
			name:      "zero hours interval, the months fraction drives",
			now:       testNow,
			task:      bothTask(6, 0),
			equipment: meter(550),
			last:      doneAt(midnight(2025, time.November, 1), 500),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-05-01", nextDueHours: floatPtr(500), trigger: TriggerMonths, dueInDays: intPtr(-45), dueInHours: floatPtr(-50), urgency: frac(226, 181)},
		},
		{
			// Both overdue; only hours gives a fraction, so it drives.
			name:      "zero months interval, the hours fraction drives",
			now:       testNow,
			task:      bothTask(0, 100),
			equipment: meter(650),
			last:      doneAt(midnight(2026, time.March, 1), 500),
			want:      dueStatusWant{status: "overdue", nextDueDate: "2026-03-01", nextDueHours: floatPtr(600), trigger: TriggerHours, dueInDays: intPtr(-106), dueInHours: floatPtr(-50), urgency: frac(150, 100)},
		},
	})
}
