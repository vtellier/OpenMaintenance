package tests

import (
	"net/http"
	"testing"

	"github.com/vtellier/OpenMaintenance/internal/attachments"
)

// Issue #233: the photo counts of a space's interventions come from a query
// that reads only that space's photos, not the whole table.
func TestCountByOwner_OnlyReadsTheSpace(t *testing.T) {
	w := newCrossWorld(t)
	space := openSpace(t, w.h.DB)
	files := attachments.New(w.h.DB, w.dir)

	got, err := files.CountByOwner(attachments.Photo, space.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[w.a.inv] != 1 {
		t.Errorf("photos counted in my-space = %v, want only intervention %d: 1", got, w.a.inv)
	}
	docs, err := files.CountByOwner(attachments.Document, space.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(docs) != 1 || docs[w.a.eq] != 1 {
		t.Errorf("documents counted in my-space = %v, want only equipment %d: 1", docs, w.a.eq)
	}
}

// Issue #233: a caller in two spaces reaches rows of both by id, but a body
// never names a row of the other one: the check is the row's own space, not
// the caller's spaces.
func TestTwoSpacesOfTheCaller_ByIdWorksAndReferencesStayInTheSpace(t *testing.T) {
	w := newCrossWorld(t)
	createSpace(t, w.e, w.alice, "Second")
	second := seedSpaceRows(t, w.e, w.alice, "second")

	eq := decode[map[string]any](t, as(w.e, w.alice, http.MethodGet, "/api/equipments/"+itoa(second.eq), nil), http.StatusOK)
	if eq["space"] != "second" {
		t.Errorf("equipment of the second space = %v, want it to carry its space", eq["space"])
	}
	for _, path := range []string{
		"/api/equipments/" + itoa(second.eq) + "/tasks", "/api/tasks/" + itoa(second.task) + "/interventions",
		"/api/interventions/" + itoa(second.inv) + "/files", "/api/equipments/" + itoa(second.eq) + "/files/" + second.doc,
	} {
		if rec := as(w.e, w.alice, http.MethodGet, path, nil); rec.Code != http.StatusOK {
			t.Errorf("GET %s as a member of that space: %d (%s)", path, rec.Code, rec.Body.String())
		}
	}

	exceptional := decode[map[string]any](t, as(w.e, w.alice, http.MethodPost, "/api/spaces/my-space/interventions",
		map[string]any{"equipment_id": w.a.eq, "exceptional_label": "Repair", "date": pastDate()}), http.StatusCreated)
	exceptionalPath := "/api/interventions/" + itoa(int(exceptional["id"].(float64)))

	for _, tc := range []struct {
		name, method, path, wantError string
		body                          map[string]any
	}{
		{"a new equipment in a group of the other space", "POST", "/api/spaces/my-space/equipments", "Group not found",
			map[string]any{"name": "x", "group_id": second.group}},
		{"an equipment in a group of the other space", "PUT", "/api/equipments/" + itoa(w.a.eq), "Group not found",
			map[string]any{"name": "x", "group_id": second.group}},
		{"a task on an equipment of the other space", "POST", "/api/spaces/my-space/tasks", "equipment not found",
			map[string]any{"equipment_id": second.eq, "name": "x", "months_interval": 1}},
		{"a task moved to an equipment of the other space", "PUT", "/api/tasks/" + itoa(w.a.task), "equipment not found",
			map[string]any{"equipment_id": second.eq, "name": "x", "months_interval": 1}},
		{"an intervention on a task of the other space", "POST", "/api/spaces/my-space/interventions", "task not found",
			map[string]any{"task_id": second.task, "date": pastDate()}},
		{"an intervention moved to a task of the other space", "PUT", "/api/interventions/" + itoa(w.a.inv), "task not found",
			map[string]any{"task_id": second.task, "date": pastDate()}},
		{"an exceptional intervention on an equipment of the other space", "POST", "/api/spaces/my-space/interventions", "equipment not found",
			map[string]any{"equipment_id": second.eq, "exceptional_label": "x", "date": pastDate()}},
		{"an exceptional intervention moved to an equipment of the other space", "PUT", exceptionalPath, "equipment not found",
			map[string]any{"equipment_id": second.eq, "exceptional_label": "x", "date": pastDate()}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			before := w.snapshot(t)
			rec := as(w.e, w.alice, tc.method, tc.path, tc.body)
			if rec.Code != http.StatusBadRequest || errorOf(t, rec) != tc.wantError {
				t.Errorf("got %d (%s), want 400 %s", rec.Code, rec.Body.String(), tc.wantError)
			}
			if after := w.snapshot(t); after != before {
				t.Errorf("the data changed")
			}
		})
	}
}
