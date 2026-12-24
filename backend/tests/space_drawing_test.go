package tests

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/labstack/echo/v4"
)

// Issue #315, slice 4: a space has a drawing, shown in Home's header:
// boat, car, house or none (doc/spaces.md, "Drawing"). none by default,
// read on the list of the spaces, chosen when creating a space and when
// updating it; always none on an open instance.

// postSpace sends a create of a space with the body given, drawing included
// or not.
func postSpace(t *testing.T, e *echo.Echo, who *http.Cookie, body map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	return as(e, who, http.MethodPost, "/api/spaces", body)
}

// putSpaceDrawing sends an update of a space with the body given, drawing
// included or not.
func putSpaceDrawing(w spaceWorld, who *http.Cookie, slug string, body map[string]any) *httptest.ResponseRecorder {
	return as(w.e, who, http.MethodPut, "/api/spaces/"+slug, body)
}

// drawingsOf returns the drawing of each of the account's spaces, by slug.
func drawingsOf(t *testing.T, e *echo.Echo, who *http.Cookie) map[string]string {
	t.Helper()
	out := map[string]string{}
	for _, s := range mySpaces(t, e, who) {
		out[s.Slug] = s.Drawing
	}
	return out
}

// Issue #315: none by default, for a new space and for the one of before
// v3.0.0; the list answers each space's drawing; a create answers the
// drawing it stored.
func TestSpaceDrawing_ListAndCreate(t *testing.T) {
	w := newSpaceWorld(t)

	if got := drawingsOf(t, w.e, w.alice); got["my-space"] != "none" {
		t.Errorf("alice's spaces = %v, want my-space with drawing none", got)
	}
	if got := drawingsOf(t, w.e, w.bob); got["our-boat"] != "none" {
		t.Errorf("bob's spaces = %v, want our-boat with drawing none", got)
	}

	created := decode[spaceRow](t, postSpace(t, w.e, w.bob, map[string]any{"name": "The car", "drawing": "car"}), http.StatusCreated)
	if created.Drawing != "car" {
		t.Errorf("created = %+v, want drawing car", created)
	}
	got := drawingsOf(t, w.e, w.bob)
	if got["our-boat"] != "none" || got["the-car"] != "car" {
		t.Errorf("bob's spaces = %v, want our-boat none and the-car car", got)
	}
}

// Issue #315: an unknown drawing is refused with 400 and its reason, on
// create and on update, storing nothing.
func TestSpaceDrawing_UnknownDrawingIs400(t *testing.T) {
	w := newSpaceWorld(t)

	for _, drawing := range []string{"plane", ""} {
		rec := postSpace(t, w.e, w.bob, map[string]any{"name": "Plane", "drawing": drawing})
		if rec.Code != http.StatusBadRequest || errorOf(t, rec) != "drawing must be boat, car, house or none" {
			t.Errorf("create with drawing %q: got %d %s, want 400 drawing must be boat, car, house or none", drawing, rec.Code, rec.Body.String())
		}
	}
	if got := mySpaces(t, w.e, w.bob); len(got) != 1 {
		t.Errorf("nothing should be created, bob has %+v", got)
	}

	rec := putSpaceDrawing(w, w.bob, "our-boat", map[string]any{"name": "Our boat", "slug": "our-boat", "drawing": "plane"})
	if rec.Code != http.StatusBadRequest || errorOf(t, rec) != "drawing must be boat, car, house or none" {
		t.Errorf("update with drawing plane: got %d %s, want 400 drawing must be boat, car, house or none", rec.Code, rec.Body.String())
	}
	if got := mySpaces(t, w.e, w.bob); got[0].Drawing != "none" {
		t.Errorf("nothing should change, got %+v", got)
	}
}

// Issue #315: an update answers the drawing it stored; without a drawing it
// keeps its own.
func TestSpaceDrawing_Update(t *testing.T) {
	w := newSpaceWorld(t)

	updated := decode[spaceRow](t, putSpaceDrawing(w, w.bob, "our-boat", map[string]any{"name": "Our boat", "slug": "our-boat", "drawing": "house"}), http.StatusOK)
	if updated.Drawing != "house" {
		t.Errorf("updated = %+v, want drawing house", updated)
	}

	kept := decode[spaceRow](t, putSpace(w, w.bob, "our-boat", "The boat", "our-boat"), http.StatusOK)
	if kept.Name != "The boat" || kept.Drawing != "house" {
		t.Errorf("kept = %+v, want The boat with drawing house", kept)
	}
	if got := drawingsOf(t, w.e, w.bob); got["our-boat"] != "house" {
		t.Errorf("bob's spaces = %v, want our-boat with drawing house", got)
	}

	back := decode[spaceRow](t, putSpaceDrawing(w, w.bob, "our-boat", map[string]any{"name": "The boat", "slug": "our-boat", "drawing": "none"}), http.StatusOK)
	if back.Drawing != "none" {
		t.Errorf("back = %+v, want drawing none", back)
	}
}

// Issue #315: on an open instance the one space's drawing is always none,
// whatever the column holds: its space cannot be edited (doc/spaces.md,
// "Drawing").
func TestSpaceDrawing_OpenInstanceAlwaysNone(t *testing.T) {
	e, h, _ := newTestServer(t)

	got := mySpaces(t, e, nil)
	if len(got) != 1 || got[0].Role != nil || got[0].Drawing != "none" {
		t.Fatalf("got %+v, want My space, no role, drawing none", got)
	}

	if _, err := h.DB.Exec(`UPDATE spaces SET drawing = 'boat'`); err != nil {
		t.Fatalf("set drawing: %v", err)
	}
	if got := mySpaces(t, e, nil); got[0].Drawing != "none" {
		t.Errorf("got %+v, want drawing none on an open instance", got)
	}
}

// Issue #315: the answer of joining a space stays slug, name and role, with
// no drawing (doc/spaces.md, the routes table).
func TestSpaceDrawing_JoinAnswerHasNoDrawing(t *testing.T) {
	w := newSpaceWorld(t)
	inv := spaceInvite(t, w, w.bob, "our-boat")

	rec := joinWith(w, w.carol, inv.Token)
	if rec.Code != http.StatusOK {
		t.Fatalf("join: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("body %q: %v", rec.Body.String(), err)
	}
	if _, ok := body["drawing"]; ok {
		t.Errorf("the join answer carries a drawing: %s", rec.Body.String())
	}
}
