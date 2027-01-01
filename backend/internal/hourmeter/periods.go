package hourmeter

import (
	"database/sql"
	"fmt"
	"strconv"

	"github.com/vtellier/OpenMaintenance/internal/apierror"
	dbpackage "github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// PeriodError is the refusal of a save that leaves a reading outside its
// counter period, or two replacements on one day (doc/data-model.md,
// "Counter periods").
type PeriodError struct{ refusal *apierror.Error }

func (e PeriodError) Error() string { return e.refusal.Error() }

func (e PeriodError) Unwrap() error { return e.refusal }

func periodError(code generated.ErrorCode, message string, params apierror.Params) PeriodError {
	return PeriodError{apierror.New(code, message, params)}
}

// CheckCounterPeriods checks an intervention just written in tx, a create
// (before is nil) or an edit, against the equipment's hour-meter
// replacements, as they are with it. Its reading must lie within its counter
// period; when it is a replacement, so must the readings of the periods it
// bounds, or bounded before the edit. A PeriodError must abort tx.
func CheckCounterPeriods(tx *sql.Tx, before, intervention *models.Intervention) error {
	if intervention.EquipmentID == nil || intervention.HoursAt == nil {
		return nil
	}
	eq, err := dbpackage.GetEquipmentTx(tx, *intervention.EquipmentID)
	if err != nil {
		return err
	}
	after := eq.Replacements
	if intervention.MeterStart != nil {
		for _, r := range after {
			if r.InterventionID != intervention.ID && r.Date == intervention.Date {
				return periodError(generated.ErrorCodeReplacementDateTaken,
					"This equipment already has an hour-meter replacement on that date", nil)
			}
		}
	}
	if err := checkPeriod(after, *intervention); err != nil {
		return err
	}
	if intervention.MeterStart == nil {
		return nil
	}

	others, err := dbpackage.ListInterventionsByEquipmentTx(tx, eq.ID)
	if err != nil {
		return err
	}
	var former models.Replacements
	if before != nil {
		former = withFormer(after, *before)
	}
	outside := 0
	for _, inv := range others {
		if inv.ID == intervention.ID {
			continue
		}
		if (bounds(after, intervention.ID, inv) || bounds(former, intervention.ID, inv)) && checkPeriod(after, inv) != nil {
			outside++
		}
	}
	if outside == 0 {
		return nil
	}
	message := "1 intervention of this equipment has a reading outside the counter period this replacement would give it"
	if outside > 1 {
		message = fmt.Sprintf("%d interventions of this equipment have readings outside the counter period this replacement would give them", outside)
	}
	return periodError(generated.ErrorCodeReplacementStrandsReadings, message, apierror.Params{"count": outside})
}

// checkPeriod refuses a reading outside its counter period: below the new
// counter's first reading at its start, or above the old counter's last one at
// its end.
func checkPeriod(replacements models.Replacements, inv models.Intervention) error {
	if inv.HoursAt == nil {
		return nil
	}
	start, end := replacements.Period(inv)
	if start != nil && *inv.HoursAt < start.MeterStart {
		return periodError(generated.ErrorCodeHoursBelowNewCounter,
			fmt.Sprintf("Hours cannot be below %s h, the new counter's first reading at the hour-meter replacement of %s", hoursText(start.MeterStart), start.Date),
			apierror.Params{"hours": start.MeterStart, "date": start.Date})
	}
	if end != nil && *inv.HoursAt > end.HoursAt {
		return periodError(generated.ErrorCodeHoursAboveOldCounter,
			fmt.Sprintf("Hours cannot be above %s h, the old counter's last reading at the hour-meter replacement of %s", hoursText(end.HoursAt), end.Date),
			apierror.Params{"hours": end.HoursAt, "date": end.Date})
	}
	return nil
}

// bounds reports whether the replacement with this id starts or ends the
// counter period of an intervention.
func bounds(replacements models.Replacements, id int, inv models.Intervention) bool {
	start, end := replacements.Period(inv)
	return (start != nil && start.InterventionID == id) || (end != nil && end.InterventionID == id)
}

// withFormer returns the replacements as they were before the edit of one.
func withFormer(after models.Replacements, before models.Intervention) models.Replacements {
	former := make(models.Replacements, 0, len(after))
	placed := false
	old := models.Replacement{InterventionID: before.ID, Date: before.Date, HoursAt: *before.HoursAt, MeterStart: *before.MeterStart}
	for _, r := range after {
		if r.InterventionID == before.ID {
			continue
		}
		if !placed && r.Date > old.Date {
			former, placed = append(former, old), true
		}
		former = append(former, r)
	}
	if !placed {
		former = append(former, old)
	}
	return former
}

func hoursText(hours float64) string { return strconv.FormatFloat(hours, 'f', -1, 64) }
