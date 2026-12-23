package models

import "math"

// Replacement is an hour-meter replacement: an exceptional intervention with
// a meter_start (doc/data-model.md, "Hour-meter replacement").
type Replacement struct {
	InterventionID int
	// Date is the day the counter was changed, YYYY-MM-DD.
	Date string
	// HoursAt is the old counter's last reading.
	HoursAt float64
	// MeterStart is the new counter's first reading.
	MeterStart float64
}

// Replacements are the hour-meter replacements of one equipment, by date. Two
// never share a date. YYYY-MM-DD dates sort as text.
type Replacements []Replacement

// Period returns the replacements that start and end the counter period an
// intervention's reading belongs to; nil for an open end. The day of a
// replacement is on the new counter, except for the replacement's own
// hours_at, the last reading of the counter it ends.
func (r Replacements) Period(inv Intervention) (start, end *Replacement) {
	for i := range r {
		if r[i].Date < inv.Date || (r[i].Date == inv.Date && inv.MeterStart == nil) {
			start = &r[i]
			continue
		}
		return start, &r[i]
	}
	return start, nil
}

// Latest is the replacement that started the counter in use now, nil when
// there is none.
func (r Replacements) Latest() *Replacement {
	if len(r) == 0 {
		return nil
	}
	return &r[len(r)-1]
}

// InCurrentPeriod reports whether an intervention's reading was taken on the
// counter in use now.
func (r Replacements) InCurrentPeriod(inv Intervention) bool {
	_, end := r.Period(inv)
	return end == nil
}

// TotalAt is the total hours at an intervention's reading, nil when it has
// none (doc/data-model.md, "Total hours").
func (r Replacements) TotalAt(inv Intervention) *float64 {
	if inv.HoursAt == nil {
		return nil
	}
	start, _ := r.Period(inv)
	earlier := r[:0]
	if start != nil {
		for i := range r {
			if r[i].InterventionID == start.InterventionID {
				earlier = r[:i+1]
			}
		}
	}
	total := earlier.add(*inv.HoursAt)
	return &total
}

// TotalNow is the total hours at a reading of the counter in use now.
func (r Replacements) TotalNow(reading float64) float64 { return r.add(reading) }

// add returns the reading plus what each of these replacements' old counters
// ran beyond the new ones' first readings. With none it is the reading,
// untouched; else it is rounded to a thousandth of an hour, so sums of
// decimal readings show no binary noise.
func (r Replacements) add(reading float64) float64 {
	if len(r) == 0 {
		return reading
	}
	total := reading
	for _, replacement := range r {
		total += replacement.HoursAt - replacement.MeterStart
	}
	return math.Round(total*1000) / 1000
}
