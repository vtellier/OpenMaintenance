package tests

import (
	"net/http"
	"testing"
)

// Issue #374: PATCH /api/groups/{id} changes the fields it is sent, by the
// rules of PUT (doc/data-model.md, "Changing some fields").

func TestPatchGroup_ChangesOnlyWhatItSends(t *testing.T) {
	e, _, _ := newTestServer(t)
	add := func(body map[string]any) string {
		t.Helper()
		got := decode[map[string]any](t, send(t, e, http.MethodPost, "/api/spaces/my-space/groups", body), http.StatusCreated)
		return "/api/groups/" + itoa(int(got["id"].(float64)))
	}
	winches := add(map[string]any{"name": "Winches", "icon": "⚓"})
	add(map[string]any{"name": "Sails"})

	for _, tt := range []struct {
		changes    map[string]any
		name, icon string
	}{
		{map[string]any{"name": " Deck winches "}, "Deck winches", "⚓"},
		{map[string]any{"icon": "🚤"}, "Deck winches", "🚤"},
		{map[string]any{"name": "deck winches"}, "deck winches", "🚤"},
		{map[string]any{"icon": ""}, "deck winches", "🗂️"},
		{map[string]any{}, "deck winches", "🗂️"},
	} {
		got := decode[map[string]any](t, send(t, e, http.MethodPatch, winches, tt.changes), http.StatusOK)
		if got["name"] != tt.name || got["icon"] != tt.icon || got["space"] != "my-space" {
			t.Errorf("%v: %v", tt.changes, got)
		}
	}
	for _, tt := range []struct {
		path    string
		changes map[string]any
		code    int
		reason  string
	}{
		{winches, map[string]any{"name": ""}, http.StatusBadRequest, "Name is required"},
		{winches, map[string]any{"name": nil}, http.StatusBadRequest, "Name is required"},
		{winches, map[string]any{"name": "sails"}, http.StatusConflict, "A group with this name already exists"},
		{"/api/groups/999999", map[string]any{"name": "x"}, http.StatusNotFound, "Group not found"},
	} {
		rec := send(t, e, http.MethodPatch, tt.path, tt.changes)
		if rec.Code != tt.code || errorOf(t, rec) != tt.reason {
			t.Errorf("%v: %d %s, want %d %q", tt.changes, rec.Code, rec.Body.String(), tt.code, tt.reason)
		}
	}
}
