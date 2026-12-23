package models

import "testing"

func reading(date string, hours float64) Intervention {
	return Intervention{Date: date, HoursAt: &hours}
}

func TestReplacements_TotalAndPeriod(t *testing.T) {
	r := Replacements{
		{InterventionID: 7, Date: "2010-01-01", HoursAt: 1000.1, MeterStart: 0},
		{InterventionID: 3, Date: "2012-01-01", HoursAt: 300.2, MeterStart: 500},
	}
	own := func(rep Replacement) Intervention {
		inv := reading(rep.Date, rep.HoursAt)
		inv.ID, inv.MeterStart = rep.InterventionID, &rep.MeterStart
		return inv
	}
	for _, tc := range []struct {
		name    string
		r       Replacements
		inv     Intervention
		total   float64
		current bool
	}{
		{"no replacement: the reading, untouched", nil, reading("2011-01-01", 0.12345), 0.12345, true},
		{"before the first", r, reading("2009-12-31", 900), 900, false},
		{"the first's own reading", r, own(r[0]), 1000.1, false},
		{"on the day of the first", r, reading("2010-01-01", 2), 1002.1, false},
		{"the second's own reading", r, own(r[1]), 1300.3, false},
		{"on the last counter, which started higher", r, reading("2012-01-01", 510), 1310.3, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := tc.r.TotalAt(tc.inv); got == nil || *got != tc.total {
				t.Errorf("total = %v, want %v", got, tc.total)
			}
			if got := tc.r.InCurrentPeriod(tc.inv); got != tc.current {
				t.Errorf("in the current period = %v, want %v", got, tc.current)
			}
		})
	}
	if got := r.TotalAt(Intervention{Date: "2011-01-01"}); got != nil {
		t.Errorf("no reading gives a total of %v", *got)
	}
	if got := r.TotalNow(520); got != 1320.3 {
		t.Errorf("total now = %v, want 1320.3", got)
	}
}
