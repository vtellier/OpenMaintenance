package models

import (
	"encoding/json"
	"time"
)

// Task kinds. See "Task kinds" in doc/data-model.md.
const (
	KindInterval = "interval"
	KindExpiry   = "expiry"
)

// Set-aside reasons. See "Set aside" in doc/data-model.md.
const (
	AsideReasonProfessional = "professional"
	AsideReasonPart         = "part"
	AsideReasonMoment       = "moment"
	AsideReasonOther        = "other"
)

// SetAside is a task set aside: it needs something first. It is computed
// when the task is read, never stored as such (doc/data-model.md,
// "Set aside").
type SetAside struct {
	Reason string  `json:"reason"`
	Note   string  `json:"note,omitempty"`
	Until  *string `json:"until,omitempty"`
	Since  string  `json:"since"`
}

// IsExpiry reports whether the task is an expiry task.
func (t Task) IsExpiry() bool { return t.Kind == KindExpiry }

type Task struct {
	ID          int    `db:"id" json:"id"`
	EquipmentID int    `db:"equipment_id" json:"equipment_id"`
	Name        string `db:"name" json:"name"`
	Description string `db:"description" json:"description"`
	// Kind is KindInterval or KindExpiry; "" reads as KindInterval.
	Kind           string `db:"kind" json:"kind"`
	HoursInterval  *int   `db:"hours_interval" json:"hours_interval,omitempty"`
	MonthsInterval *int   `db:"months_interval" json:"months_interval,omitempty"`
	// CurrentExpiryDate is a YYYY-MM-DD calendar date, expiry tasks only.
	CurrentExpiryDate *string `db:"current_expiry_date" json:"current_expiry_date,omitempty"`
	// The set-aside columns, as stored on the tasks table. The public
	// SetAside is computed from them when the task is read: it is not
	// returned on a decommissioned equipment, nor from its until date on.
	AsideReason *string `db:"aside_reason" json:"-"`
	AsideNote   *string `db:"aside_note" json:"-"`
	AsideUntil  *string `db:"aside_until" json:"-"`
	AsideSince  *string `db:"aside_since" json:"-"`
	// SetAside is present while the task is set aside, computed at read
	// time. The create and update requests ignore it (doc/data-model.md).
	SetAside  *SetAside `db:"-" json:"set_aside,omitempty"`
	DueStatus string    `json:"due_status,omitempty"`
	// Missing names what an incomplete task lacks.
	Missing      []string  `json:"missing,omitempty"`
	NextDueDate  string    `json:"next_due_date,omitempty"`
	NextDueHours *float64  `json:"next_due_hours,omitempty"`
	DueTrigger   string    `json:"due_trigger,omitempty"`
	DueInDays    *int      `json:"due_in_days,omitempty"`
	DueInHours   *float64  `json:"due_in_hours,omitempty"`
	Urgency      *float64  `json:"urgency,omitempty"`
	CreatedAt    time.Time `db:"created_at" json:"created_at"`
	UpdatedAt    time.Time `db:"updated_at" json:"updated_at"`
	// PhotoCount is computed at read time, not stored on the tasks table.
	PhotoCount int `db:"-" json:"photo_count"`
	// PhotoURL is the address of the task's first photo (the oldest one whose
	// file is there), computed at read time, not stored (doc/data-model.md).
	// Absent when there is none.
	PhotoURL string `db:"-" json:"photo_url,omitempty"`
}

// UnmarshalJSON ignores set_aside, whatever its shape: the create and update
// requests do not set it (doc/data-model.md, "Set aside"), so a wrongly typed
// value is not a bind error. Answers are marshalled with the field, as usual:
// the outer SetAside below shadows the field of the alias while binding, and
// only then.
func (t *Task) UnmarshalJSON(data []byte) error {
	type taskAlias Task
	body := struct {
		SetAside json.RawMessage `json:"set_aside"`
		*taskAlias
	}{taskAlias: (*taskAlias)(t)}
	return json.Unmarshal(data, &body)
}
