package logic

import (
	"reflect"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #315: the set-aside of a task is computed from its stored columns as
// of today (doc/data-model.md, "Set aside"): absent until set, on a
// decommissioned equipment, and from the until date on.

func TestSetAsideInEffect(t *testing.T) {
	tests := []struct {
		name  string
		until *string
		today time.Time
		want  bool
	}{
		{"no until, stays until brought back", nil, testNow, true},
		{"until after today", strPtr("2026-06-20"), testNow, true},
		{"until on today, reached", strPtr("2026-06-15"), testNow, false},
		{"until before today", strPtr("2026-06-01"), testNow, false},
		{"a malformed until reads as still in effect", strPtr("tomorrow"), testNow, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			task := &models.Task{ID: 1, AsideUntil: tt.until}
			if got := SetAsideInEffect(task, tt.today); got != tt.want {
				t.Errorf("SetAsideInEffect = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestComputeSetAside(t *testing.T) {
	inService := &models.Equipment{ID: 1}
	decommissioned := &models.Equipment{ID: 1, DecommissionedAt: strPtr("2026-06-01")}

	tests := []struct {
		name      string
		task      *models.Task
		equipment *models.Equipment
		want      *models.SetAside
	}{
		{
			name:      "not set aside, no reason",
			task:      &models.Task{ID: 1, AsideSince: strPtr("2026-06-01")},
			equipment: inService,
			want:      nil,
		},
		{
			name:      "not set aside, no since",
			task:      &models.Task{ID: 1, AsideReason: strPtr("part")},
			equipment: inService,
			want:      nil,
		},
		{
			name: "set aside, reason and since only",
			task: &models.Task{
				ID: 1, AsideReason: strPtr("moment"), AsideSince: strPtr("2026-06-01"),
			},
			equipment: inService,
			want:      &models.SetAside{Reason: "moment", Since: "2026-06-01"},
		},
		{
			name: "set aside with a note and an until not reached",
			task: &models.Task{
				ID: 1, AsideReason: strPtr("other"), AsideNote: strPtr("Rigger"),
				AsideUntil: strPtr("2026-06-20"), AsideSince: strPtr("2026-06-01"),
			},
			equipment: inService,
			want: &models.SetAside{
				Reason: "other", Note: "Rigger", Until: strPtr("2026-06-20"), Since: "2026-06-01",
			},
		},
		{
			name: "the until date is reached",
			task: &models.Task{
				ID: 1, AsideReason: strPtr("part"), AsideUntil: strPtr("2026-06-15"), AsideSince: strPtr("2026-06-01"),
			},
			equipment: inService,
			want:      nil,
		},
		{
			name: "on a decommissioned equipment",
			task: &models.Task{
				ID: 1, AsideReason: strPtr("part"), AsideSince: strPtr("2026-06-01"),
			},
			equipment: decommissioned,
			want:      nil,
		},
		{
			name: "with no equipment",
			task: &models.Task{
				ID: 1, AsideReason: strPtr("part"), AsideSince: strPtr("2026-06-01"),
			},
			equipment: nil,
			want:      nil,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := ComputeSetAside(tt.task, tt.equipment, testNow)
			if !reflect.DeepEqual(got, tt.want) {
				t.Errorf("ComputeSetAside = %+v, want %+v", got, tt.want)
			}
		})
	}
}
