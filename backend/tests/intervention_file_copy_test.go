package tests

import (
	"bytes"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// Issue #316, "One photo on several interventions" (doc/file-storage.md): when
// several jobs are logged together, each photo is sent once and copied to the
// others through POST /api/interventions/{id}/files/{filename}/copy.

// copyPhoto asks the copy route to copy the photo named name of the
// intervention id to the targets.
func copyPhoto(t *testing.T, e *echo.Echo, id int, name string, targets []int) *httptest.ResponseRecorder {
	t.Helper()
	return send(t, e, http.MethodPost,
		fmt.Sprintf("/api/interventions/%d/files/%s/copy", id, name),
		map[string]any{"intervention_ids": targets})
}

func TestInterventionFileCopy_CopiesThePhotoToEachTarget(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	source := seedIntervention(t, h, eqID, taskID)
	second := seedIntervention(t, h, eqID, taskID)
	third := seedIntervention(t, h, eqID, taskID)

	rec := uploadPhoto(t, e, source, "before.png", pngBytes)
	uploaded := decode[generated.FileInfo](t, rec, http.StatusCreated)

	// The photo is sent once, on the source; the copy names the others, in
	// the order the answer must follow.
	rec = copyPhoto(t, e, source, uploaded.Name, []int{second, third})
	copies := decode[[]generated.FileInfo](t, rec, http.StatusCreated)
	if len(copies) != 2 {
		t.Fatalf("copied %d files, want 2", len(copies))
	}
	for i, wantID := range []int{second, third} {
		c := copies[i]
		if want := fmt.Sprintf("/api/interventions/%d/files/", wantID); c.Url != want+c.Name {
			t.Errorf("copy %d url = %q, want under %s", i, c.Url, want)
		}
		if c.Name == uploaded.Name {
			t.Errorf("copy %d kept the source's stored name %q", i, c.Name)
		}
		if c.OriginalName != "before.png" {
			t.Errorf("copy %d original_name = %q, want before.png", i, c.OriginalName)
		}
		if c.Size != int64(len(pngBytes)) || c.MimeType != "image/png" || c.Missing {
			t.Errorf("copy %d = %+v, want the photo's size and type, present", i, c)
		}
	}
	if copies[0].Name == copies[1].Name {
		t.Errorf("both copies share the stored name %q", copies[0].Name)
	}

	// Each copy is served under its own intervention, with the same bytes.
	for i, wantID := range []int{second, third} {
		rec = send(t, e, http.MethodGet, copies[i].Url, nil)
		if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), pngBytes) {
			t.Errorf("serve copy %d on %d: got %d, want the photo's bytes", i, wantID, rec.Code)
		}
	}

	// Each intervention has its own file: deleting one changes nothing for
	// the others, the source included.
	rec = send(t, e, http.MethodDelete, copies[0].Url, nil)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("delete the copy on %d: got %d, want 204", second, rec.Code)
	}
	for _, url := range []string{
		fmt.Sprintf("/api/interventions/%d/files/%s", source, uploaded.Name),
		copies[1].Url,
	} {
		rec = send(t, e, http.MethodGet, url, nil)
		if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), pngBytes) {
			t.Errorf("after deleting one copy, %s answers %d, want the photo's bytes", url, rec.Code)
		}
	}
	remaining := decode[[]generated.FileInfo](t, send(t, e, http.MethodGet,
		fmt.Sprintf("/api/interventions/%d/files", second), nil), http.StatusOK)
	if len(remaining) != 0 {
		t.Errorf("the deleted copy is still listed on %d: %+v", second, remaining)
	}
}

func TestInterventionFileCopy_Refusals(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	source := seedIntervention(t, h, eqID, taskID)
	target := seedIntervention(t, h, eqID, taskID)
	rec := uploadPhoto(t, e, source, "before.png", pngBytes)
	uploaded := decode[generated.FileInfo](t, rec, http.StatusCreated)

	tooMany := make([]int, 51)
	for i := range tooMany {
		tooMany[i] = target
	}
	cases := []struct {
		name      string
		id        int
		photo     string
		targets   []int
		wantCode  int
		wantError string
	}{
		{"the source intervention does not exist", missingID, uploaded.Name, []int{target},
			http.StatusNotFound, "Intervention not found"},
		{"the source photo does not exist", source, "0123456789abcdef0123456789abcdef.png", []int{target},
			http.StatusNotFound, "File not found"},
		{"more than 50 targets", source, uploaded.Name, tooMany,
			http.StatusBadRequest, "intervention_ids must list at most 50 interventions"},
		{"a target does not exist", source, uploaded.Name, []int{missingID},
			http.StatusBadRequest, "intervention not found"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := copyPhoto(t, e, tc.id, tc.photo, tc.targets)
			expectJSON(t, rec, tc.wantCode, tc.name)
			if got := errorOf(t, rec); got != tc.wantError {
				t.Errorf("error = %q, want %q", got, tc.wantError)
			}
		})
	}

	// A refusal keeps nothing: the target has no photo.
	remaining := decode[[]generated.FileInfo](t, send(t, e, http.MethodGet,
		fmt.Sprintf("/api/interventions/%d/files", target), nil), http.StatusOK)
	if len(remaining) != 0 {
		t.Errorf("the refused copies left %d files on the target", len(remaining))
	}
}

// A target outside the source's space refuses the whole copy, and nothing is
// kept, not even on the targets that were allowed.
func TestInterventionFileCopy_NothingKeptWhenOneTargetIsRefused(t *testing.T) {
	w := newCrossWorld(t)
	// Alice's intervention already holds a photo, uploaded by seedSpaceRows.
	path := fmt.Sprintf("/api/interventions/%d/files/%s/copy", w.a.inv, w.a.photo)

	before := w.snapshot(t)
	rec := as(w.e, w.alice, http.MethodPost, path,
		map[string]any{"intervention_ids": []int{w.a.inv, w.b.inv}})
	expectJSON(t, rec, http.StatusBadRequest, "a target of the other space")
	if got := errorOf(t, rec); got != "intervention not found" {
		t.Errorf("error = %q, want %q", got, "intervention not found")
	}
	if after := w.snapshot(t); after != before {
		t.Errorf("the refused copy changed the data:\nbefore:\n%s\nafter:\n%s", before, after)
	}

	rec = as(w.e, w.alice, http.MethodPost, path,
		map[string]any{"intervention_ids": []int{missingID}})
	expectJSON(t, rec, http.StatusBadRequest, "a target that does not exist")
	if got := errorOf(t, rec); got != "intervention not found" {
		t.Errorf("error = %q, want %q", got, "intervention not found")
	}
	if after := w.snapshot(t); after != before {
		t.Errorf("the refused copy changed the data:\nbefore:\n%s\nafter:\n%s", before, after)
	}
}

// An empty list of targets copies nothing and answers an empty list.
func TestInterventionFileCopy_EmptyListCopiesNothing(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	source := seedIntervention(t, h, eqID, taskID)
	rec := uploadPhoto(t, e, source, "before.png", pngBytes)
	uploaded := decode[generated.FileInfo](t, rec, http.StatusCreated)

	rec = copyPhoto(t, e, source, uploaded.Name, []int{})
	copies := decode[[]generated.FileInfo](t, rec, http.StatusCreated)
	if len(copies) != 0 {
		t.Errorf("copied %d files, want none", len(copies))
	}
}

// A body that is not JSON is refused with 400 and copies nothing.
func TestInterventionFileCopy_MalformedJSON(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	source := seedIntervention(t, h, eqID, taskID)
	target := seedIntervention(t, h, eqID, taskID)
	rec := uploadPhoto(t, e, source, "before.png", pngBytes)
	uploaded := decode[generated.FileInfo](t, rec, http.StatusCreated)

	rec = sendRaw(t, e, http.MethodPost,
		fmt.Sprintf("/api/interventions/%d/files/%s/copy", source, uploaded.Name), `{"intervention_ids": [`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("malformed JSON: expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}
	remaining := decode[[]generated.FileInfo](t, send(t, e, http.MethodGet,
		fmt.Sprintf("/api/interventions/%d/files", target), nil), http.StatusOK)
	if len(remaining) != 0 {
		t.Errorf("files on the target after the refused copy = %+v, want none", remaining)
	}
}
