package logic

import (
	"math"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

// The due-soon window is the last part of the interval, 1/dueSoonShare of it,
// up to a maximum (doc/data-model.md, "Due-soon window").
const (
	dueSoonShare    = 5 // the last 20%
	maxDueSoonDays  = 30
	maxDueSoonHours = 10.0
)

// calendarDateLayout is the storage format of the TEXT columns holding a
// plain calendar date: equipments.commissioned_at,
// tasks.current_expiry_date and interventions.expiry_date.
const calendarDateLayout = "2006-01-02"

// dateBaseline returns the date a task's time-based interval is counted from,
// and false when there is none.
//
// Precedence:
//  1. the last intervention's date — the task was actually performed then;
//  2. the equipment's commissioned_at — when the equipment entered service.
//
// equipment.created_at is never a baseline: it is only when the row was
// inserted in this app. A nil, empty or malformed commissioned_at means there
// is no baseline (never a zero time).
func dateBaseline(equipment models.Equipment, lastIntervention *models.Intervention) (time.Time, bool) {
	if lastIntervention != nil {
		if day, ok := interventionDay(lastIntervention); ok {
			return day, true
		}
	}

	if equipment.CommissionedAt != nil {
		if commissioned, err := time.Parse(calendarDateLayout, *equipment.CommissionedAt); err == nil && !commissioned.IsZero() {
			return commissioned, true
		}
	}

	return time.Time{}, false
}

// Driving triggers of a due status.
const (
	TriggerMonths = "months"
	TriggerHours  = "hours"
	TriggerExpiry = "expiry"
)

// The values only the user can give, named when a rule lacks one ("Incomplete"
// in doc/data-model.md).
const (
	MissingExpiryDate   = "expiry_date"
	MissingDateBaseline = "date_baseline"
	MissingHoursReading = models.MissingHoursReading
)

// DueStatus is a task's derived due status. See "Derived: due status" in
// doc/data-model.md.
type DueStatus struct {
	// Status is "overdue", "incomplete", "due_soon" or "ok".
	Status string
	// Missing names what the rules lack while Status is "incomplete", nil
	// otherwise: MissingExpiryDate, or MissingDateBaseline then
	// MissingHoursReading.
	Missing []string
	// NextDueDate is the months rule's due date or, for an expiry task, the
	// current expiry date. "" when neither rule gives a date.
	NextDueDate string
	// NextDueHours is in total hours ("Total hours" in doc/data-model.md). Nil
	// when the task has no hours rule on this equipment.
	NextDueHours *float64
	// Trigger is the rule that drives Status (TriggerMonths, TriggerHours
	// or, for an expiry task, always TriggerExpiry), or "" when no rule
	// applies.
	Trigger string
	// DueInDays is the whole calendar days to NextDueDate, negative once
	// past. Nil when NextDueDate is "".
	DueInDays *int
	// DueInHours is NextDueHours minus the current total hours, negative once
	// reached or passed. Nil when the hours rule does not apply.
	DueInHours *float64
	// Urgency is the fraction of the interval elapsed since the baseline,
	// the greater of the rules that apply: 0 just done, 1 at the due point,
	// above 1 once past. Nil when no rule gives one. Clients rank tasks by
	// Status, then Urgency.
	Urgency *float64
}

// ComputeDueStatus derives a task's due status as of now, from the task's
// interventions, in any order. The current time is a parameter, not read from
// the wall clock, so callers control it: production passes time.Now(), tests
// pass a fixed instant. Only the UTC date of now counts: every date rule works
// on calendar dates, with no time of day.
//
// Each rule that applies gives its own status and fraction of its interval
// elapsed. The driving trigger is the rule with the worse status; on the same
// status, the one with the greater fraction; months if equal. Its status is
// the task's, and the greater fraction is its urgency.
//
// A rule that lacks a value only the user can give is incomplete: a months rule
// without any baseline date (never performed, no commissioning date), an hours
// rule on an equipment with no reading. It has no amount and no fraction. The
// task is then incomplete unless its other rule is overdue.
//
// A task of a decommissioned equipment is never due: it gets the zero
// DueStatus, with none of the fields.
func ComputeDueStatus(task models.Task, equipment models.Equipment, interventions []models.Intervention, now time.Time) DueStatus {
	if equipment.IsDecommissioned() {
		return DueStatus{}
	}
	if task.IsExpiry() {
		return expiryDueStatus(task, interventions, utcDate(now))
	}

	today := utcDate(now)
	lastIntervention := latest(interventions)
	baselineDate, hasBaselineDate := dateBaseline(equipment, lastIntervention)
	baselineHours, hasBaselineHours := hoursBaseline(equipment.Replacements, interventions)

	due := DueStatus{Status: "ok"}
	// "" while a rule does not apply.
	var monthsStatus, hoursStatus string
	// nil while a rule does not apply or has no fraction: its interval is not
	// positive, or it has no baseline date.
	var monthsFraction, hoursFraction *float64
	var missing []string

	if task.MonthsInterval != nil {
		if !hasBaselineDate {
			// Never performed and no commissioning date: there is no way to
			// know when the task is due, and the app never invents a date.
			monthsStatus = "incomplete"
			missing = append(missing, MissingDateBaseline)
		} else {
			nextDate := addMonths(baselineDate, *task.MonthsInterval)
			due.NextDueDate = nextDate.Format("2006-01-02")
			days := calendarDaysUntil(nextDate, today)
			due.DueInDays = &days
			// Elapsed / interval in calendar days: the baseline's date to the
			// due date, minus the days still to go.
			intervalDays := calendarDaysUntil(nextDate, baselineDate)
			if intervalDays > 0 {
				f := float64(intervalDays-days) / float64(intervalDays)
				monthsFraction = &f
			}

			monthsStatus = dateRuleStatus(days, min(intervalDays/dueSoonShare, maxDueSoonDays))
		}
	}

	// Without an hours baseline (performed, never with a reading) the hours
	// rule gives nothing: counting from 0 would make the task overdue right
	// after it was done (#81).
	if task.HoursInterval != nil && equipment.TracksHours && hasBaselineHours {
		nextHours := baselineHours + float64(*task.HoursInterval)
		due.NextDueHours = &nextHours

		if equipment.Hours == nil {
			hoursStatus = "incomplete"
			missing = append(missing, MissingHoursReading)
		} else {
			currentHours := *equipment.HoursTotal()
			inHours := nextHours - currentHours
			due.DueInHours = &inHours
			if *task.HoursInterval > 0 {
				f := (currentHours - baselineHours) / float64(*task.HoursInterval)
				hoursFraction = &f
			}

			hoursStatus = "ok"
			if currentHours >= nextHours {
				hoursStatus = "overdue"
			} else if inHours <= maxDueSoonHours && inHours*dueSoonShare <= float64(*task.HoursInterval) {
				hoursStatus = "due_soon"
			}
		}
	}

	switch {
	case monthsStatus != "" && monthsDrive(monthsStatus, hoursStatus, monthsFraction, hoursFraction):
		due.Trigger, due.Status = TriggerMonths, monthsStatus
	case hoursStatus != "":
		due.Trigger, due.Status = TriggerHours, hoursStatus
	}
	if due.Status == "incomplete" {
		due.Missing = missing
	}
	due.Urgency = greater(monthsFraction, hoursFraction)

	return due
}

// fittedExpiredUrgency is the urgency of an expiry task whose part was
// fitted already expired: the largest double, above any fraction.
const fittedExpiredUrgency = math.MaxFloat64

// expiryDueStatus derives an expiry task's due status: it is due on the
// expiry date of the part fitted by the latest intervention. See "Expiry
// rule" in doc/data-model.md.
func expiryDueStatus(task models.Task, interventions []models.Intervention, today time.Time) DueStatus {
	due := DueStatus{Trigger: TriggerExpiry}
	last := latest(interventions)
	expiry, ok := currentExpiryDate(task, last)
	if !ok {
		// No part with a known expiry date: whether it has expired is unknown.
		due.Status = "incomplete"
		due.Missing = []string{MissingExpiryDate}
		return due
	}

	due.NextDueDate = expiry.Format("2006-01-02")
	days := calendarDaysUntil(expiry, today)
	due.DueInDays = &days
	// No interval repeats here, so the window is always the maximum.
	due.Status = dateRuleStatus(days, maxDueSoonDays)

	// With only the task's current expiry date there is no date fitted to
	// measure from: no urgency.
	if fitted, ok := interventionDay(last); ok {
		// The fraction of the shelf life left when fitted that has elapsed.
		// A part fitted already expired has none to divide by: it ranks at
		// the top of the overdue tasks.
		f := fittedExpiredUrgency
		if shelfLife := calendarDaysUntil(expiry, fitted); shelfLife > 0 {
			f = float64(shelfLife-days) / float64(shelfLife)
		}
		due.Urgency = &f
	}
	return due
}

// interventionDay returns the day of an intervention, at midnight UTC, and
// false when there is no intervention or its date is not a YYYY-MM-DD date.
func interventionDay(intervention *models.Intervention) (time.Time, bool) {
	if intervention == nil {
		return time.Time{}, false
	}
	day, err := time.Parse(calendarDateLayout, intervention.Date)
	return day, err == nil
}

// currentExpiryDate returns the expiry date an expiry task is due on, and
// false when there is none: the latest intervention's expiry date, else,
// before any intervention, the task's current expiry date. A missing or
// malformed date means there is none (never a zero time).
func currentExpiryDate(task models.Task, last *models.Intervention) (time.Time, bool) {
	date := task.CurrentExpiryDate
	if last != nil {
		date = last.ExpiryDate
	}
	if date == nil {
		return time.Time{}, false
	}
	expiry, err := time.Parse(calendarDateLayout, *date)
	if err != nil || expiry.IsZero() {
		return time.Time{}, false
	}
	return expiry, true
}

// dateRuleStatus is the status of a rule due in days calendar days: overdue
// from its due date (0 or less), due soon in the last window days before it, ok
// earlier.
func dateRuleStatus(daysToGo, window int) string {
	switch {
	case daysToGo <= 0:
		return "overdue"
	case daysToGo <= window:
		return "due_soon"
	}
	return "ok"
}

// hoursBaseline returns the total hours a task's hour-based interval is counted
// from, and false when there is none.
//
// It is the total hours at the hours_at of the most recent intervention that has one;
// interventions logged without a reading are skipped. A task never performed
// counts from 0. A task performed, but never with a reading, has no baseline.
func hoursBaseline(replacements models.Replacements, interventions []models.Intervention) (float64, bool) {
	if len(interventions) == 0 {
		return 0, true
	}
	var withReading []models.Intervention
	for _, inv := range interventions {
		if inv.HoursAt != nil {
			withReading = append(withReading, inv)
		}
	}
	if last := latest(withReading); last != nil {
		return *replacements.TotalAt(*last), true
	}
	return 0, false
}

// addMonths returns t plus n calendar months, on the same day of the month,
// or the target month's last day when that day does not exist there: Jan 31
// + 1 month is Feb 28, not Mar 3 as time.AddDate gives (#80).
func addMonths(t time.Time, n int) time.Time {
	first := time.Date(t.Year(), t.Month()+time.Month(n), 1, t.Hour(), t.Minute(), t.Second(), t.Nanosecond(), t.Location())
	lastDay := first.AddDate(0, 1, -1).Day()
	return first.AddDate(0, 0, min(t.Day(), lastDay)-1)
}

// latest returns the most recent of interventions by date, the later logged
// (higher id) on the same date, or nil when there are none.
func latest(interventions []models.Intervention) *models.Intervention {
	var last *models.Intervention
	for i := range interventions {
		inv := &interventions[i]
		// YYYY-MM-DD dates sort as text.
		if last == nil || inv.Date > last.Date || (inv.Date == last.Date && inv.ID > last.ID) {
			last = inv
		}
	}
	return last
}

// monthsDrive reports whether the months rule, which applies, drives rather
// than the hours rule: hours does not apply, or months has the worse status,
// or the same status and a fraction elapsed at least as great. When both are
// incomplete neither has a fraction, and months drives.
func monthsDrive(monthsStatus, hoursStatus string, monthsFraction, hoursFraction *float64) bool {
	if statusRank(monthsStatus) != statusRank(hoursStatus) {
		return statusRank(monthsStatus) > statusRank(hoursStatus)
	}
	return greater(monthsFraction, hoursFraction) == monthsFraction
}

// greater returns the greater of two optional fractions, a when they are
// equal, nil when both are nil.
func greater(a, b *float64) *float64 {
	switch {
	case a == nil:
		return b
	case b == nil || *a >= *b:
		return a
	}
	return b
}

// utcDate returns the UTC date of an instant, at midnight UTC: "today" of the
// Due status, in the same form as a parsed YYYY-MM-DD date.
func utcDate(instant time.Time) time.Time {
	y, m, d := instant.UTC().Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

// calendarDaysUntil returns the whole calendar days from one date to another,
// both at midnight UTC: positive while due is after from, 0 on the same date,
// negative once past. This is the one place a day amount is computed.
func calendarDaysUntil(due, from time.Time) int {
	return int(due.Sub(from) / (24 * time.Hour))
}

// statusRank orders statuses from best to worst; "" (rule does not apply)
// ranks below "ok".
func statusRank(status string) int {
	switch status {
	case "ok":
		return 1
	case "due_soon":
		return 2
	case "incomplete":
		return 3
	case "overdue":
		return 4
	}
	return 0
}

// CompareTaskUrgency orders two tasks by the order every place that orders
// tasks uses (doc/data-model.md, "Ranking tasks by urgency"): due status,
// most urgent first, then urgency, highest first — a task without one after
// those with one — then name, then id. The name compares alphabetically,
// capitals and accents ignored as everywhere else (Normalize), the raw name
// breaking a tie. It returns a negative number when a ranks first, a
// positive one when b does, 0 when they tie (two tasks never do: the id
// decides).
func CompareTaskUrgency(a, b models.Task) int {
	if ra, rb := statusRank(a.DueStatus), statusRank(b.DueStatus); ra != rb {
		return rb - ra
	}
	switch {
	case a.Urgency == nil && b.Urgency == nil:
	case b.Urgency == nil:
		return -1
	case a.Urgency == nil:
		return 1
	case *a.Urgency > *b.Urgency:
		return -1
	case *a.Urgency < *b.Urgency:
		return 1
	}
	if na, nb := Normalize(a.Name), Normalize(b.Name); na != nb {
		if na < nb {
			return -1
		}
		return 1
	}
	if a.Name != b.Name {
		if a.Name < b.Name {
			return -1
		}
		return 1
	}
	return a.ID - b.ID
}
