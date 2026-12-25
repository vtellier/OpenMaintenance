package logic

import (
	"fmt"
	"testing"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #318: CompareTaskUrgency orders two tasks by the order every place
// that orders tasks uses (doc/data-model.md, "Ranking tasks by urgency"):
// due status, most urgent first, then urgency, highest first — a task
// without one after those with one — then name, then id. The name compares
// alphabetically, capitals and accents ignored as everywhere else in the
// search, the raw name breaking a tie, then the id.

func signOf(n int) int {
	switch {
	case n < 0:
		return -1
	case n > 0:
		return 1
	}
	return 0
}

func TestCompareTaskUrgency(t *testing.T) {
	tests := []struct {
		name string
		a, b models.Task
		want int // negative when a ranks first, positive when b does
	}{
		{
			name: "overdue before incomplete",
			a:    models.Task{DueStatus: "overdue"},
			b:    models.Task{DueStatus: "incomplete"},
			want: -1,
		},
		{
			name: "incomplete before due soon",
			a:    models.Task{DueStatus: "incomplete"},
			b:    models.Task{DueStatus: "due_soon"},
			want: -1,
		},
		{
			name: "due soon before ok",
			a:    models.Task{DueStatus: "due_soon"},
			b:    models.Task{DueStatus: "ok"},
			want: -1,
		},
		{
			name: "ok before no status",
			a:    models.Task{DueStatus: "ok"},
			b:    models.Task{},
			want: -1,
		},
		{
			name: "higher urgency first within a status",
			a:    models.Task{DueStatus: "overdue", Urgency: floatPtr(1.5)},
			b:    models.Task{DueStatus: "overdue", Urgency: floatPtr(1.2)},
			want: -1,
		},
		{
			name: "a task without urgency after one with",
			a:    models.Task{DueStatus: "ok"},
			b:    models.Task{DueStatus: "ok", Urgency: floatPtr(0.5)},
			want: 1,
		},
		{
			name: "two tasks without urgency tie on it, the name decides",
			a:    models.Task{DueStatus: "ok", Name: "Beta"},
			b:    models.Task{DueStatus: "ok", Name: "Alpha"},
			want: 1,
		},
		{
			name: "the name ignores capitals",
			a:    models.Task{DueStatus: "ok", Name: "anchor"},
			b:    models.Task{DueStatus: "ok", Name: "Zodiac"},
			want: -1,
		},
		{
			name: "the name ignores accents",
			a:    models.Task{DueStatus: "ok", Name: "Écoute"},
			b:    models.Task{DueStatus: "ok", Name: "Zodiac"},
			want: -1,
		},
		{
			name: "the raw name breaks a tie the folding leaves",
			a:    models.Task{DueStatus: "ok", Name: "écoute"},
			b:    models.Task{DueStatus: "ok", Name: "Ecoute"},
			want: 1,
		},
		{
			name: "the id breaks a name tie",
			a:    models.Task{DueStatus: "ok", Name: "Oil", ID: 2},
			b:    models.Task{DueStatus: "ok", Name: "Oil", ID: 1},
			want: 1,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := signOf(CompareTaskUrgency(tt.a, tt.b)); got != tt.want {
				t.Errorf("CompareTaskUrgency(a, b) sign = %d, want %d (a: %s, b: %s)", got, tt.want, taskBrief(tt.a), taskBrief(tt.b))
			}
			if got := signOf(CompareTaskUrgency(tt.b, tt.a)); got != -tt.want {
				t.Errorf("CompareTaskUrgency(b, a) sign = %d, want %d (a: %s, b: %s)", got, -tt.want, taskBrief(tt.a), taskBrief(tt.b))
			}
		})
	}
}

// taskBrief names the fields the order reads, for failure messages.
func taskBrief(t models.Task) string {
	urgency := "nil"
	if t.Urgency != nil {
		urgency = fmt.Sprintf("%.2f", *t.Urgency)
	}
	return fmt.Sprintf("status %q, urgency %s, name %q, id %d", t.DueStatus, urgency, t.Name, t.ID)
}
