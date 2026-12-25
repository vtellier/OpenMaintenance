package models

import (
	"encoding/json"
	"time"
)

// MissingHoursReading is the code of an hour-meter reading the user has not
// given yet (doc/data-model.md, "Incomplete").
const MissingHoursReading = "hours_reading"

type Equipment struct {
	ID   int    `db:"id" json:"id"`
	Name string `db:"name" json:"name"`
	// Space is the slug of the equipment's space; SpaceID its id, which the
	// API never shows.
	Space          string  `db:"-" json:"space"`
	SpaceID        int64   `db:"space_id" json:"-"`
	Description    string  `db:"description" json:"description"`
	CommissionedAt *string `db:"commissioned_at" json:"commissioned_at,omitempty"`
	// DecommissionedAt is the YYYY-MM-DD date the equipment left service; nil
	// while it is in service (doc/data-model.md, "Decommissioning").
	DecommissionedAt *string `db:"decommissioned_at" json:"decommissioned_at"`
	Icon             string  `db:"icon" json:"icon"`
	GroupID          *int    `db:"group_id" json:"group_id"`
	// Photo is the equipment's photo, computed at read time, never stored
	// (doc/data-model.md, "Visual identity"): absent when it has none. The
	// handlers fill it; the create and edit requests never set it.
	Photo          *File      `db:"-" json:"photo,omitempty"`
	TracksHours    bool       `db:"tracks_hours" json:"tracks_hours"`
	Hours          *float64   `db:"hours" json:"hours"`
	HoursUpdatedAt *time.Time `db:"hours_updated_at" json:"hours_updated_at"`
	CreatedAt      time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt      time.Time  `db:"updated_at" json:"updated_at"`
	// Replacements are its hour-meter replacements, read with it. The API
	// shows what they add up to, hours_total.
	Replacements Replacements `db:"-" json:"-"`
}

// HoursTotal is the total hours at the equipment's reading, nil when it has
// none (doc/data-model.md, "Total hours").
func (e Equipment) HoursTotal() *float64 {
	if e.Hours == nil {
		return nil
	}
	total := e.Replacements.TotalNow(*e.Hours)
	return &total
}

// IsDecommissioned reports whether the equipment has left service: it has a
// decommissioning date. An empty one is none.
func (e Equipment) IsDecommissioned() bool {
	return e.DecommissionedAt != nil && *e.DecommissionedAt != ""
}

// Missing names what the equipment lacks by itself, whatever its tasks: its
// hour-meter reading when it tracks hours and has none. A decommissioned
// equipment lacks nothing (doc/data-model.md, "Incomplete").
func (e Equipment) Missing() []string {
	if e.TracksHours && e.Hours == nil && !e.IsDecommissioned() {
		return []string{MissingHoursReading}
	}
	return nil
}

// MarshalJSON adds the computed hours_total and missing to the stored fields,
// so every answer that holds an equipment has them.
func (e Equipment) MarshalJSON() ([]byte, error) {
	type stored Equipment
	return json.Marshal(struct {
		stored
		HoursTotal *float64 `json:"hours_total,omitempty"`
		Missing    []string `json:"missing,omitempty"`
	}{stored(e), e.HoursTotal(), e.Missing()})
}
