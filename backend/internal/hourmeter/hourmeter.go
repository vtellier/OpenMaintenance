// Package hourmeter owns every change to an equipment's hour-meter: the
// reading (hours) and its freshness (hours_updated_at). It enforces the rules
// of doc/data-model.md, "What changes the reading":
//
//   - a reading is never negative;
//   - the reading never goes backwards, except through Correct ("Correct
//     reading"), the user's deliberate fix of a wrong reading, and through
//     RestoreUndo, which puts back the reading a batch log found before it
//     ran (doc/data-model.md, "Logging several jobs");
//   - an explicit reading (the initial one, "Update hours", "Same hours")
//     always refreshes the freshness, even when the value is unchanged;
//   - a reading captured by an intervention refreshes it only when it raises
//     the reading;
//   - editing equipment metadata touches neither: db.UpdateEquipment does not
//     write them, and only this package calls db.SetEquipmentHours (or its
//     Tx variant).
package hourmeter

import (
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/apierror"
	dbpackage "github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

var (
	// ErrEquipmentNotFound is returned by RecordIntervention when the
	// intervention's equipment does not exist (any more). It is not
	// sql.ErrNoRows, which callers read as the intervention being gone.
	ErrEquipmentNotFound = errors.New("equipment not found")
	// ErrNotTracked is returned when confirming the reading of an equipment
	// that does not track hours.
	ErrNotTracked = apierror.New(generated.ErrorCodeHoursNotTracked, "equipment does not track hours", nil)
	// ErrNegative is returned for a reading below zero.
	ErrNegative = apierror.New(generated.ErrorCodeHoursNegative, "Hours cannot be negative", nil)
)

// CheckReading rejects a negative reading. Every value entered as a reading
// goes through it: the explicit ones here, and an intervention's hours_at,
// which its handler checks before storing the intervention.
func CheckReading(hours float64) error {
	if hours < 0 {
		return ErrNegative
	}
	return nil
}

// TurnOn records the initial reading when the hour-meter is turned on, at
// creation or later on an existing equipment. The reading may not be lower
// than one kept from an earlier tracking period. A nil initial records
// nothing. The caller persists tracks_hours itself.
func TurnOn(db *sql.DB, eq *models.Equipment, initial *float64) error {
	if initial == nil {
		return nil
	}
	return confirm(db, eq, *initial)
}

// Confirm records an explicit reading from "Update hours" or "Same hours".
func Confirm(db *sql.DB, eq *models.Equipment, hours float64) error {
	if !eq.TracksHours {
		return ErrNotTracked
	}
	return confirm(db, eq, hours)
}

// RecordIntervention applies the reading captured by an intervention when it
// is logged or edited. It raises the equipment's reading, and refreshes its
// freshness, only when hours_at is strictly greater than the current reading,
// was read on the counter in use now, and the equipment tracks hours. It runs in tx, the transaction that stores
// the intervention, so the two are saved together or not at all: any error
// must abort that transaction.
func RecordIntervention(tx *sql.Tx, intervention *models.Intervention) error {
	if intervention.HoursAt == nil || intervention.EquipmentID == nil {
		return nil
	}
	eq, err := dbpackage.GetEquipmentTx(tx, *intervention.EquipmentID)
	if errors.Is(err, sql.ErrNoRows) {
		// Not sql.ErrNoRows: callers read that as the intervention being gone.
		return ErrEquipmentNotFound
	}
	if err != nil {
		return err
	}
	// A reading of an earlier counter, a replacement's own included, says
	// nothing of the counter in use now.
	if !eq.Replacements.InCurrentPeriod(*intervention) {
		return nil
	}
	hours := *intervention.HoursAt
	if !eq.TracksHours || (eq.Hours != nil && hours <= *eq.Hours) {
		return nil
	}
	// A reading raised meanwhile by another request makes this one stale
	// (not written): it changes nothing, like any reading that is not higher.
	_, err = dbpackage.SetEquipmentHoursTx(tx, eq.ID, hours, time.Now())
	return err
}

// ReadingInDoubt is the equipment's reading when the change just saved to
// before leaves it in doubt (doc/data-model.md, "Reading in doubt"): before
// carried it, on the counter in use now, and no intervention of that counter
// does any more. It is nil otherwise, and for a replacement, whose reading is
// the old counter's. The web app decides it on its own, from what it loaded
// before the change (frontend/src/lib/readingDoubt.ts).
func ReadingInDoubt(db *sql.DB, before *models.Intervention) (*float64, error) {
	if before.MeterStart != nil || before.HoursAt == nil || before.EquipmentID == nil {
		return nil, nil
	}
	eq, err := dbpackage.GetEquipment(db, *before.EquipmentID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if !eq.TracksHours || eq.Hours == nil || *before.HoursAt != *eq.Hours || !eq.Replacements.InCurrentPeriod(*before) {
		return nil, nil
	}
	left, err := dbpackage.ListInterventionsByEquipment(db, eq.ID)
	if err != nil {
		return nil, err
	}
	for _, inv := range left {
		if inv.MeterStart == nil && inv.HoursAt != nil && *inv.HoursAt == *eq.Hours && eq.Replacements.InCurrentPeriod(inv) {
			return nil, nil
		}
	}
	return eq.Hours, nil
}

// Correct records the reading the user confirms through "Correct reading":
// any value of 0 or more, lower than the current one included. It and
// RestoreUndo are the only paths that can lower the reading, and it refreshes
// the freshness. Deleting an intervention, or lowering its hours_at, never
// calls it by itself: the user decides (doc/data-model.md, "Reading in doubt").
func Correct(db *sql.DB, eq *models.Equipment, hours float64) error {
	if !eq.TracksHours {
		return ErrNotTracked
	}
	if err := CheckReading(hours); err != nil {
		return err
	}
	now := time.Now()
	if err := dbpackage.CorrectEquipmentHours(db, eq.ID, hours, now); err != nil {
		return err
	}
	eq.Hours = &hours
	eq.HoursUpdatedAt = &now
	eq.UpdatedAt = now
	return nil
}

// RestoreUndo puts back, in tx, the reading and the freshness an undo token
// held before a batch logged jobs (doc/data-model.md, "Logging several jobs").
// It is the undo's own path: it writes the before values whatever they are,
// lower included, at their exact timestamps, and clears them when the token
// held none. The handler has already checked that nothing moved since, so the
// values it restores are exactly what the batch found. Nil clears.
func RestoreUndo(tx *sql.Tx, equipmentID int, hours *float64, hoursUpdatedAt *time.Time) error {
	return dbpackage.RestoreEquipmentHoursTx(tx, equipmentID, hours, hoursUpdatedAt)
}

// confirm stores an explicit reading: never lower than the current one, and
// fresh even when unchanged.
func confirm(db *sql.DB, eq *models.Equipment, hours float64) error {
	if err := CheckReading(hours); err != nil {
		return err
	}
	if eq.Hours != nil && hours < *eq.Hours {
		return backwards(fmt.Sprintf("%s (%s h)", backwardsText, hoursText(*eq.Hours)), eq.Hours)
	}
	return write(db, eq, hours)
}

const backwardsText = "hours cannot be lower than the current reading"

// backwards is the refusal of an explicit reading lower than the current one,
// which is given to the app when it is known.
func backwards(message string, current *float64) error {
	var params apierror.Params
	if current != nil {
		params = apierror.Params{"current": *current}
	}
	return apierror.New(generated.ErrorCodeReadingLower, message, params)
}

// write persists the reading as of now and mirrors it on eq. The database
// refuses to lower the stored reading, so a request racing with one that
// raised it meanwhile is refused instead of moving the meter back.
func write(db *sql.DB, eq *models.Equipment, hours float64) error {
	now := time.Now()
	written, err := dbpackage.SetEquipmentHours(db, eq.ID, hours, now)
	if err != nil {
		return err
	}
	if !written {
		var current *float64
		if stored, err := dbpackage.GetEquipment(db, eq.ID); err == nil {
			current = stored.Hours
		}
		return backwards(backwardsText, current)
	}
	eq.Hours = &hours
	eq.HoursUpdatedAt = &now
	eq.UpdatedAt = now
	return nil
}
