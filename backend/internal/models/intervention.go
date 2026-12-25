package models

import "time"

type Intervention struct {
	ID               int     `db:"id" json:"id"`
	TaskID           *int    `db:"task_id" json:"task_id"`
	EquipmentID      *int    `db:"equipment_id" json:"equipment_id"`
	ExceptionalLabel *string `db:"exceptional_label" json:"exceptional_label,omitempty"`
	// Date is the calendar day of the intervention, a YYYY-MM-DD string.
	Date        string   `db:"date" json:"date"`
	Location    *string  `db:"location" json:"location,omitempty"`
	PerformedBy *string  `db:"performed_by" json:"performed_by,omitempty"`
	Comments    *string  `db:"comments" json:"comments,omitempty"`
	HoursAt     *float64 `db:"hours_at" json:"hours_at"`
	// MeterStart is the new counter's first reading, on an hour-meter
	// replacement only: an intervention is one exactly when it has it. Its
	// HoursAt is then the old counter's last reading.
	MeterStart *float64 `db:"meter_start" json:"meter_start,omitempty"`
	// HoursTotal is the total hours at HoursAt, computed at read time from the
	// equipment's replacements, not stored.
	HoursTotal *float64 `db:"-" json:"hours_total,omitempty"`
	// ExpiryDate is the YYYY-MM-DD expiry date of the part fitted, on an
	// expiry task's interventions only.
	ExpiryDate *string   `db:"expiry_date" json:"expiry_date,omitempty"`
	CreatedAt  time.Time `db:"created_at" json:"created_at"`
	UpdatedAt  time.Time `db:"updated_at" json:"updated_at"`
	// PhotoCount is computed at read time, not stored on the interventions table.
	PhotoCount int `db:"-" json:"photo_count"`
	// PhotoURL is the address of the intervention's first photo, as on a task
	// (doc/data-model.md), computed at read time, not stored. Absent when
	// there is none.
	PhotoURL string `db:"-" json:"photo_url,omitempty"`
}
