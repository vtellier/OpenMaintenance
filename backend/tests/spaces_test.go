package tests

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/labstack/echo/v4"
)

// spaceRow is a space as the API shows it.
type spaceRow struct {
	Slug string  `json:"slug"`
	Name string  `json:"name"`
	Role *string `json:"role"`
}

func (s spaceRow) roleOr(def string) string {
	if s.Role == nil {
		return def
	}
	return *s.Role
}

func decode[T any](t *testing.T, rec *httptest.ResponseRecorder, wantCode int) T {
	t.Helper()
	var v T
	if rec.Code != wantCode {
		t.Fatalf("got %d (%s), want %d", rec.Code, rec.Body.String(), wantCode)
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &v); err != nil {
		t.Fatalf("body %q: %v", rec.Body.String(), err)
	}
	return v
}

// as sends a request as the account of the cookie, or with none when nil.
func as(e *echo.Echo, who *http.Cookie, method, path string, body any) *httptest.ResponseRecorder {
	if who == nil {
		return do(e, method, path, body)
	}
	return do(e, method, path, body, who)
}

func mySpaces(t *testing.T, e *echo.Echo, who *http.Cookie) []spaceRow {
	t.Helper()
	return decode[[]spaceRow](t, as(e, who, http.MethodGet, "/api/spaces", nil), http.StatusOK)
}

func createSpace(t *testing.T, e *echo.Echo, who *http.Cookie, name string) spaceRow {
	t.Helper()
	return decode[spaceRow](t, do(e, http.MethodPost, "/api/spaces", map[string]string{"name": name}, who), http.StatusCreated)
}

// Issue #233: on an open instance GET /api/spaces answers the one space, with
// no role: there is no account to be a member.
func TestListSpaces_OpenInstanceShowsTheOneSpace(t *testing.T) {
	e, _, _ := newTestServer(t)

	got := mySpaces(t, e, nil)

	if len(got) != 1 || got[0].Slug != "my-space" || got[0].Name != "My space" || got[0].Role != nil {
		t.Fatalf("got %+v, want My space with a null role", got)
	}
}

// Issue #233: the caller's spaces are the ones they are a member of, by name,
// with their role. An account in no space sees none.
func TestListSpaces_OnlyTheCallersSpacesByName(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true) // owns the open instance's space
	seedAccount(t, h, "bob", goodPassword, false)
	alice := signIn(t, e, "alice", goodPassword)
	bob := signIn(t, e, "bob", goodPassword)

	if got := mySpaces(t, e, bob); len(got) != 0 {
		t.Fatalf("bob is in no space, got %+v", got)
	}
	createSpace(t, e, alice, "Zodiac")
	createSpace(t, e, alice, "Boat")
	createSpace(t, e, bob, "Bob's house")

	got := mySpaces(t, e, alice)

	want := []spaceRow{{"boat", "Boat", nil}, {"my-space", "My space", nil}, {"zodiac", "Zodiac", nil}}
	if len(got) != len(want) {
		t.Fatalf("got %+v, want 3 spaces", got)
	}
	for i := range want {
		if got[i].Slug != want[i].Slug || got[i].Name != want[i].Name || got[i].roleOr("") != "owner" {
			t.Errorf("space %d = %+v, want %s as owner", i, got[i], want[i].Slug)
		}
	}
	if got := mySpaces(t, e, bob); len(got) != 1 || got[0].Slug != "bob-s-house" {
		t.Errorf("bob sees %+v, want only his own space", got)
	}
}

// Issue #233: creating a space makes the caller its owner, with a slug made
// from the name; a taken slug gets -2, -3...; names need not be unique.
func TestCreateSpace_OwnerWithASlugFromTheName(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, false)
	alice := signIn(t, e, "alice", goodPassword)
	bob := signIn(t, e, "bob", goodPassword)

	first := createSpace(t, e, alice, "  Our boat ")
	second := createSpace(t, e, bob, "Our boat")
	third := createSpace(t, e, bob, "Our Boat")
	emoji := createSpace(t, e, bob, "🚤")

	for _, tc := range []struct {
		got        spaceRow
		slug, name string
	}{
		{first, "our-boat", "Our boat"},
		{second, "our-boat-2", "Our boat"},
		{third, "our-boat-3", "Our Boat"},
		{emoji, "space", "🚤"},
	} {
		if tc.got.Slug != tc.slug || tc.got.Name != tc.name || tc.got.roleOr("") != "owner" {
			t.Errorf("created %+v, want %s %q as owner", tc.got, tc.slug, tc.name)
		}
	}
}

// Issue #233: an empty or too long name is refused and nothing is created.
func TestCreateSpace_RefusesABadName(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	alice := signIn(t, e, "alice", goodPassword)

	for name, want := range map[string]string{"": "Name is required", "   ": "Name is required"} {
		rec := do(e, http.MethodPost, "/api/spaces", map[string]string{"name": name}, alice)
		if rec.Code != http.StatusBadRequest || errorOf(t, rec) != want {
			t.Errorf("name %q: got %d %s, want 400 %q", name, rec.Code, rec.Body.String(), want)
		}
	}
	long := make([]byte, 101)
	for i := range long {
		long[i] = 'a'
	}
	if rec := do(e, http.MethodPost, "/api/spaces", map[string]string{"name": string(long)}, alice); rec.Code != http.StatusBadRequest {
		t.Errorf("101 characters: got %d, want 400", rec.Code)
	}
	if got := mySpaces(t, e, alice); len(got) != 1 {
		t.Errorf("nothing should be created, alice has %+v", got)
	}
}

// Issue #233: the space routes answer 401 on an open instance, except
// GET /api/spaces: there is no account to act as. Without a session they
// answer 401 as every gated route does.
func TestSpaceRoutes_Unauthorized(t *testing.T) {
	e, h, _ := newTestServer(t)
	routes := []struct {
		method, path string
		body         any
	}{
		{http.MethodPost, "/api/spaces", map[string]string{"name": "Boat"}},
		{http.MethodPut, "/api/spaces/my-space", map[string]string{"name": "Boat", "slug": "boat"}},
		{http.MethodDelete, "/api/spaces/my-space", nil},
		{http.MethodGet, "/api/spaces/my-space/members", nil},
		{http.MethodPut, "/api/spaces/my-space/members/alice", map[string]string{"role": "owner"}},
		{http.MethodDelete, "/api/spaces/my-space/members/alice", nil},
	}
	for _, r := range routes {
		t.Run("open instance "+r.method+" "+r.path, func(t *testing.T) {
			if rec := do(e, r.method, r.path, r.body); rec.Code != http.StatusUnauthorized {
				t.Errorf("got %d (%s), want 401", rec.Code, rec.Body.String())
			}
		})
	}
	seedAccount(t, h, "alice", goodPassword, true)
	for _, r := range append(routes, struct {
		method, path string
		body         any
	}{http.MethodGet, "/api/spaces", nil}) {
		t.Run("no session "+r.method+" "+r.path, func(t *testing.T) {
			if rec := do(e, r.method, r.path, r.body); rec.Code != http.StatusUnauthorized {
				t.Errorf("got %d (%s), want 401", rec.Code, rec.Body.String())
			}
		})
	}
}
