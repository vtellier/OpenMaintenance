package logic

import (
	"time"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

// SetAsideInEffect reports whether the stored set-aside of a task still holds
// as of today: it has not reached its until date. From that date on the API no
// longer returns set_aside, without rewriting anything (doc/data-model.md,
// "Set aside"). A malformed until date is read as still in effect.
func SetAsideInEffect(task *models.Task, today time.Time) bool {
	if task.AsideUntil == nil {
		return true
	}
	until, err := time.Parse(calendarDateLayout, *task.AsideUntil)
	return err != nil || today.Before(until)
}

// ComputeSetAside returns the set_aside of a task as of today, computed from
// its stored columns: nil when the task is not set aside, when the equipment
// is decommissioned or missing, and from the until date on
// (doc/data-model.md, "Set aside").
func ComputeSetAside(task *models.Task, equipment *models.Equipment, today time.Time) *models.SetAside {
	if task.AsideReason == nil || task.AsideSince == nil {
		return nil
	}
	if equipment == nil || equipment.IsDecommissioned() {
		return nil
	}
	if !SetAsideInEffect(task, today) {
		return nil
	}
	sa := &models.SetAside{Reason: *task.AsideReason, Since: *task.AsideSince, Until: task.AsideUntil}
	if task.AsideNote != nil {
		sa.Note = *task.AsideNote
	}
	return sa
}
