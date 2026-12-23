package tests

import (
	"net/http"
	"testing"
)

// Issue #302: commissioned_at is a calendar date, so a create or an edit that
// sends anything but YYYY-MM-DD is refused and stores nothing
// (doc/data-model.md, "Calendar dates and timestamps").
func TestCommissioningDate_MalformedIsRefused(t *testing.T) {
	const reason = "commissioned_at must be a YYYY-MM-DD date"

	for _, value := range []string{"not-a-date", "01/03/2025", "2026-06-24T22:00:00Z", "2025-02-30"} {
		t.Run(value, func(t *testing.T) {
			e, _, _ := newTestServer(t)
			got := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/equipments",
				map[string]any{"name": "Life raft", "commissioned_at": value}),
				http.StatusBadRequest, "create")
			if got["error"] != reason {
				t.Errorf("create error = %v, want %q", got["error"], reason)
			}
			if list := decodeList(t, send(t, e, http.MethodGet, "/api/spaces/my-space/equipments", nil)); len(list) != 0 {
				t.Errorf("equipments = %v, want none", list)
			}

			created := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/equipments",
				map[string]any{"name": "Life raft", "commissioned_at": "2020-05-01"}),
				http.StatusCreated, "create with a date")
			path := "/api/equipments/" + itoa(int(created["id"].(float64)))
			got = expectJSON(t, send(t, e, http.MethodPut, path,
				map[string]any{"name": "Renamed", "commissioned_at": value}),
				http.StatusBadRequest, "edit")
			if got["error"] != reason {
				t.Errorf("edit error = %v, want %q", got["error"], reason)
			}
			after := expectJSON(t, send(t, e, http.MethodGet, path, nil), http.StatusOK, "get")
			if after["name"] != "Life raft" || after["commissioned_at"] != "2020-05-01" {
				t.Errorf("a refused edit stored name %v, commissioned_at %v", after["name"], after["commissioned_at"])
			}
		})
	}
}

// Issue #302: an empty commissioned_at is none.
func TestCommissioningDate_EmptyIsNone(t *testing.T) {
	e, _, _ := newTestServer(t)
	created := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/equipments",
		map[string]any{"name": "Life raft", "commissioned_at": ""}),
		http.StatusCreated, "create")
	if v, ok := created["commissioned_at"]; ok {
		t.Errorf("create answered commissioned_at = %q, want none", v)
	}
	path := "/api/equipments/" + itoa(int(created["id"].(float64)))
	updated := expectJSON(t, send(t, e, http.MethodPut, path,
		map[string]any{"name": "Life raft", "commissioned_at": ""}), http.StatusOK, "edit")
	if v, ok := updated["commissioned_at"]; ok {
		t.Errorf("edit answered commissioned_at = %q, want none", v)
	}
}
