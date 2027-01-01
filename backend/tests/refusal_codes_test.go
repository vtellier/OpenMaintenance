package tests

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/hourmeter"
	"github.com/vtellier/OpenMaintenance/internal/models"
	"gopkg.in/yaml.v3"
)

func expectListedInContract(t *testing.T, code string, params map[string]any) {
	t.Helper()
	raw, err := os.ReadFile("../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var spec struct {
		Components struct {
			Schemas struct {
				ErrorCode struct {
					Enum   []string            `yaml:"enum"`
					Params map[string][]string `yaml:"x-params"`
				} `yaml:"ErrorCode"`
			} `yaml:"schemas"`
		} `yaml:"components"`
	}
	if err := yaml.Unmarshal(raw, &spec); err != nil {
		t.Fatal(err)
	}
	listed := spec.Components.Schemas.ErrorCode
	if !slices.Contains(listed.Enum, code) {
		t.Errorf("openapi.yaml does not list the code %q", code)
	}
	var names []string
	for name := range params {
		names = append(names, name)
	}
	slices.Sort(names)
	want := slices.Sorted(slices.Values(listed.Params[code]))
	if !slices.Equal(names, want) {
		t.Errorf("params of %q are %v, openapi.yaml lists %v", code, names, want)
	}
}

func expectRefusal(t *testing.T, rec *httptest.ResponseRecorder, status int, code, message string, params map[string]any) {
	t.Helper()
	expectListedInContract(t, code, params)
	var got struct {
		Error  string         `json:"error"`
		Code   string         `json:"code"`
		Params map[string]any `json:"params"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("body is not an error object: %q", rec.Body.String())
	}
	if rec.Code != status || got.Code != code || got.Error != message || !reflect.DeepEqual(got.Params, params) {
		t.Errorf("got %d %s, want %d code %q, error %q, params %v", rec.Code, rec.Body.String(), status, code, message, params)
	}
}

func TestRefusalCodes_SignIn(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	seedAccount(t, h, "alice", goodPassword, true)

	expectRefusal(t, attempt(e, localClient, "alice", "not the password"),
		http.StatusUnauthorized, "wrong_credentials", "Wrong username or password", nil)

	expectRefusal(t, attempt(e, "8.8.8.8:50000", "alice", goodPassword),
		http.StatusForbidden, "https_required", "Use HTTPS to sign in: your password would cross the network unencrypted.", nil)

	failTimes(t, e, 3, localClient, "alice")
	attempt(e, localClient, "alice", "not the password")
	expectRefusal(t, attempt(e, localClient, "alice", goodPassword),
		http.StatusTooManyRequests, "too_many_attempts", "Too many failed attempts. Try again later.", nil)
}

func TestRefusalCodes_PasswordAndUsernameRules(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice.admin.long", goodPassword, true)
	admin := signIn(t, e, "alice.admin.long", goodPassword)
	change := func(current, new string) *httptest.ResponseRecorder {
		return do(e, http.MethodPut, "/api/account/password",
			map[string]string{"current_password": current, "new_password": new}, admin)
	}

	expectRefusal(t, change("not the password", goodPassword), http.StatusBadRequest,
		"wrong_current_password", "The current password is wrong.", nil)
	expectRefusal(t, change(goodPassword, "short"), http.StatusBadRequest,
		"password_too_short", "Use at least 12 characters.", map[string]any{"min": 12.0})
	expectRefusal(t, change(goodPassword, strings.Repeat("a", 257)), http.StatusBadRequest,
		"password_too_long", "Use at most 256 characters.", map[string]any{"max": 256.0})
	expectRefusal(t, change(goodPassword, "ALICE.ADMIN.LONG"), http.StatusBadRequest,
		"password_is_username", "The password must not be the username.", nil)
	expectRefusal(t, change(goodPassword, "qwertyuiop123"), http.StatusBadRequest,
		"password_too_common", "This password is too common. Choose another one.", nil)

	token := newAccountWithLink(t, h, "bob", time.Now())
	rec := do(e, http.MethodPost, "/api/set-password", map[string]string{"token": token, "password": "short"})
	expectRefusal(t, rec, http.StatusBadRequest,
		"password_too_short", "Use at least 12 characters.", map[string]any{"min": 12.0})

	invite := newInvite(t, e, admin)
	expectRefusal(t, useInvite(e, invite.Token, "a b", goodPassword), http.StatusBadRequest,
		"username_invalid", `A username has 3 to 32 characters: letters a-z, digits, ".", "_" and "-".`,
		map[string]any{"min": 3.0, "max": 32.0})
	expectRefusal(t, useInvite(e, invite.Token, "carol", "short"), http.StatusBadRequest,
		"password_too_short", "Use at least 12 characters.", map[string]any{"min": 12.0})
	expectRefusal(t, useInvite(e, invite.Token, "bob", goodPassword), http.StatusBadRequest,
		"username_taken", "This username is taken.", nil)
}

func TestRefusalCodes_Links(t *testing.T) {
	e, _, _ := newTestServer(t)
	unknown := strings.Repeat("0", 43)
	const linkText = "This link has expired or was already used. Ask the person who runs this OpenMaintenance for a new one."
	const inviteText = "This invite has expired or was already used. Ask the person who sent it for a new one."

	expectRefusal(t, do(e, http.MethodPost, "/api/set-password/lookup", map[string]string{"token": unknown}),
		http.StatusNotFound, "link_expired", linkText, nil)
	expectRefusal(t, do(e, http.MethodPost, "/api/set-password", map[string]string{"token": unknown, "password": goodPassword}),
		http.StatusNotFound, "link_expired", linkText, nil)
	expectRefusal(t, do(e, http.MethodPost, "/api/invite/lookup", map[string]string{"token": unknown}),
		http.StatusNotFound, "invite_expired", inviteText, nil)
	expectRefusal(t, useInvite(e, unknown, "carol", goodPassword),
		http.StatusNotFound, "invite_expired", inviteText, nil)
}

func TestRefusalCodes_SecondFactorAndLocale(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	seedAccount(t, h, "alice", goodPassword, true)
	cookie := signIn(t, e, "alice", goodPassword)
	call := func(method, path string, body map[string]string) *httptest.ResponseRecorder {
		return do(e, method, "/api/account/"+path, body, cookie)
	}
	password := map[string]string{"current_password": goodPassword}
	wrongPassword := map[string]string{"current_password": "not the password"}

	expectRefusal(t, call(http.MethodPost, "second-factor/setup", wrongPassword),
		http.StatusBadRequest, "wrong_current_password", "The current password is wrong.", nil)
	expectRefusal(t, call(http.MethodPost, "second-factor/confirm", map[string]string{"code": "000000"}),
		http.StatusNotFound, "no_setup_open", "No setup is open. Start again.", nil)
	expectRefusal(t, call(http.MethodPost, "second-factor/recovery-codes", password),
		http.StatusNotFound, "second_factor_off", "The second factor is off.", nil)
	expectRefusal(t, call(http.MethodPost, "second-factor/disable", map[string]string{"current_password": goodPassword, "code": "000000"}),
		http.StatusNotFound, "second_factor_off", "The second factor is off.", nil)

	if rec := call(http.MethodPost, "second-factor/setup", password); rec.Code != http.StatusOK {
		t.Fatalf("setup: %d %s", rec.Code, rec.Body.String())
	}
	expectRefusal(t, call(http.MethodPost, "second-factor/confirm", map[string]string{"code": "not a code"}),
		http.StatusBadRequest, "wrong_code", "Wrong code.", nil)
	if _, err := h.DB.Exec(`UPDATE second_factors SET confirmed_at = created_at`); err != nil {
		t.Fatalf("confirm the setup: %v", err)
	}
	expectRefusal(t, call(http.MethodPost, "second-factor/setup", password),
		http.StatusConflict, "second_factor_on", "The second factor is already on.", nil)
	expectRefusal(t, call(http.MethodPost, "second-factor/disable", map[string]string{"current_password": goodPassword, "code": "not a code"}),
		http.StatusBadRequest, "wrong_code", "Wrong code.", nil)

	expectRefusal(t, call(http.MethodPut, "locale", map[string]string{"language": "de"}),
		http.StatusBadRequest, "unsupported_language", "Unsupported language. Choose from en, fr, es or null to clear.", nil)
	expectRefusal(t, call(http.MethodPut, "locale", map[string]string{"region": "ZZ"}),
		http.StatusBadRequest, "unknown_region", "Unknown region. Provide a valid ISO 3166-1 alpha-2 code or null to clear.", nil)
}

func TestRefusalCodes_AccountsAndInvites(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, false)
	alice := signIn(t, e, "alice", goodPassword)
	bob := signIn(t, e, "bob", goodPassword)

	expectRefusal(t, do(e, http.MethodGet, "/api/accounts", nil, bob),
		http.StatusForbidden, "admin_only", "admin only", nil)
	expectRefusal(t, do(e, http.MethodPost, "/api/invites", nil, bob),
		http.StatusForbidden, "admin_only", "admin only", nil)
	expectRefusal(t, do(e, http.MethodDelete, "/api/accounts/alice", nil, alice),
		http.StatusBadRequest, "own_account", "You cannot do this to your own account.", nil)
	for _, name := range []string{"nobody", "a b"} {
		expectRefusal(t, do(e, http.MethodDelete, "/api/accounts/"+url.PathEscape(name), nil, alice),
			http.StatusNotFound, "no_such_account", "No such account.", nil)
	}
	expectRefusal(t, do(e, http.MethodPost, "/api/accounts/nobody/password-link", nil, alice),
		http.StatusNotFound, "no_such_account", "No such account.", nil)
	expectRefusal(t, do(e, http.MethodDelete, "/api/invites/999", nil, alice),
		http.StatusNotFound, "no_such_invite", "No such pending invite.", nil)
}

func TestRefusalCodes_AccessTokens(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	alice := signIn(t, e, "alice", goodPassword)
	var spaces []struct {
		Slug string `json:"slug"`
	}
	if rec := do(e, http.MethodPost, "/api/spaces", map[string]string{"name": "Our boat"}, alice); rec.Code != http.StatusCreated {
		t.Fatalf("create a space: %d %s", rec.Code, rec.Body.String())
	}
	if err := json.Unmarshal(do(e, http.MethodGet, "/api/spaces", nil, alice).Body.Bytes(), &spaces); err != nil || len(spaces) == 0 {
		t.Fatalf("list spaces: %v", err)
	}
	create := func(name, space, password string) *httptest.ResponseRecorder {
		return do(e, http.MethodPost, "/api/account/tokens",
			map[string]any{"name": name, "spaces": []string{space}, "current_password": password}, alice)
	}
	slug := spaces[0].Slug

	expectRefusal(t, create(strings.Repeat("a", 101), slug, goodPassword), http.StatusBadRequest,
		"token_name_invalid", "The name must be 1 to 100 characters, on one line.", map[string]any{"min": 1.0, "max": 100.0})
	expectRefusal(t, create("agent", slug, "not the password"), http.StatusBadRequest,
		"wrong_current_password", "The current password is wrong.", nil)
	expectRefusal(t, create("agent", "no-such-space", goodPassword), http.StatusBadRequest,
		"space_not_found", "Space not found", nil)
	for i := 0; i < 20; i++ {
		if rec := create("agent", slug, goodPassword); rec.Code != http.StatusCreated {
			t.Fatalf("token %d: %d %s", i, rec.Code, rec.Body.String())
		}
	}
	expectRefusal(t, create("agent", slug, goodPassword), http.StatusConflict,
		"too_many_tokens", "You have 20 access tokens already: revoke one first.", map[string]any{"max": 20.0})
	expectRefusal(t, do(e, http.MethodDelete, "/api/account/tokens/999999", nil, alice),
		http.StatusNotFound, "token_not_found", "Access token not found", nil)
}

func TestRefusalCodes_SpaceAccess(t *testing.T) {
	w := newSpaceWorld(t)
	invite := spaceInvite(t, w, w.bob, "our-boat")
	w.addMember(t, "our-boat", "carol", "member")

	for _, r := range []struct{ method, path string }{
		{http.MethodGet, "/api/spaces/nowhere/members"},
		{http.MethodGet, "/api/spaces/nowhere/equipments"},
		{http.MethodDelete, "/api/spaces/nowhere"},
	} {
		expectRefusal(t, as(w.e, w.bob, r.method, r.path, nil), http.StatusNotFound, "space_not_found", "Space not found", nil)
	}
	for _, r := range []struct {
		method, path string
		body         any
	}{
		{http.MethodPut, "/api/spaces/our-boat", map[string]string{"name": "Boat", "slug": "boat"}},
		{http.MethodDelete, "/api/spaces/our-boat", nil},
		{http.MethodPut, "/api/spaces/our-boat/members/bob", map[string]string{"role": "member"}},
		{http.MethodDelete, "/api/spaces/our-boat/members/bob", nil},
		{http.MethodGet, "/api/spaces/our-boat/invites", nil},
		{http.MethodPost, "/api/spaces/our-boat/invites", nil},
		{http.MethodDelete, fmt.Sprintf("/api/invites/%d", invite.ID), nil},
	} {
		expectRefusal(t, as(w.e, w.carol, r.method, r.path, r.body), http.StatusForbidden, "owners_only", "owners only", nil)
	}

	open, _, _ := newTestServer(t)
	expectRefusal(t, do(open, http.MethodGet, "/api/spaces/nowhere/equipments", nil),
		http.StatusNotFound, "space_not_found", "Space not found", nil)
}

func TestRefusalCodes_SpaceNameAndAddress(t *testing.T) {
	w := newSpaceWorld(t)
	create := func(name string) *httptest.ResponseRecorder {
		return as(w.e, w.bob, http.MethodPost, "/api/spaces", map[string]string{"name": name})
	}
	for _, rec := range []*httptest.ResponseRecorder{create("  "), putSpace(w, w.bob, "our-boat", "", "boat")} {
		expectRefusal(t, rec, http.StatusBadRequest, "space_name_required", "Name is required", nil)
	}
	for _, rec := range []*httptest.ResponseRecorder{create(strings.Repeat("a", 101)), putSpace(w, w.bob, "our-boat", strings.Repeat("a", 101), "boat")} {
		expectRefusal(t, rec, http.StatusBadRequest, "space_name_too_long", "Name needs at most 100 characters.", map[string]any{"max": 100.0})
	}
	expectRefusal(t, putSpace(w, w.bob, "our-boat", "Boat", "a"), http.StatusBadRequest,
		"space_address_length", "The address needs 2 to 40 characters.", map[string]any{"min": 2.0, "max": 40.0})
	expectRefusal(t, putSpace(w, w.bob, "our-boat", "Boat", "My Boat"), http.StatusBadRequest,
		"space_address_characters", "The address can only have the letters a to z in lower case, digits and -.", nil)
	expectRefusal(t, putSpace(w, w.bob, "our-boat", "Boat", "-boat"), http.StatusBadRequest,
		"space_address_dash", "The address cannot start or end with -.", nil)
	expectRefusal(t, putSpace(w, w.bob, "our-boat", "Boat", "my-space"), http.StatusConflict,
		"space_address_taken", "This address is taken.", nil)
}

func TestRefusalCodes_Members(t *testing.T) {
	w := newSpaceWorld(t)
	for _, rec := range []*httptest.ResponseRecorder{
		setRole(w, w.bob, "our-boat", "carol", "owner"),
		removeMember(w, w.bob, "our-boat", "carol"),
		removeMember(w, w.bob, "our-boat", "a%20b"),
	} {
		expectRefusal(t, rec, http.StatusNotFound, "no_such_member", "No such member.", nil)
	}
	for _, rec := range []*httptest.ResponseRecorder{
		setRole(w, w.bob, "our-boat", "bob", "member"),
		removeMember(w, w.bob, "our-boat", "bob"),
	} {
		expectRefusal(t, rec, http.StatusConflict, "last_owner", "A space needs at least one owner.", nil)
	}
}

func TestRefusalCodes_SpaceInvitesAndAccountRemoval(t *testing.T) {
	w := newSpaceWorld(t)
	admins := newInvite(t, w.e, w.alice)
	expectRefusal(t, joinWith(w, w.carol, admins.Token), http.StatusNotFound,
		"invite_creates_account", "This invite creates an account: sign out to use it.", nil)

	invite := spaceInvite(t, w, w.bob, "our-boat")
	rec := joinWith(w, w.bob, invite.Token)
	expectListedInContract(t, "already_member", nil)
	if got := decode[map[string]string](t, rec, http.StatusConflict); got["code"] != "already_member" || got["slug"] != "our-boat" {
		t.Errorf("already a member: got %v", got)
	}

	expectRefusal(t, do(w.e, http.MethodDelete, "/api/accounts/bob", nil, w.alice), http.StatusConflict,
		"last_owner_of_space", "This account is the last owner of a space.", nil)
}

func TestRefusalCodes_Groups(t *testing.T) {
	e, _, _ := newTestServer(t)
	create := func(name string) *httptest.ResponseRecorder {
		return send(t, e, http.MethodPost, "/api/spaces/my-space/groups", map[string]any{"name": name})
	}
	sails := expectJSON(t, create("Sails"), http.StatusCreated, "create a group")
	winches := expectJSON(t, create("Winches"), http.StatusCreated, "create a group")
	path := "/api/groups/" + itoa(int(winches["id"].(float64)))

	for _, rec := range []*httptest.ResponseRecorder{create("  "), send(t, e, http.MethodPut, path, map[string]any{"name": ""})} {
		expectRefusal(t, rec, http.StatusBadRequest, "name_required", "Name is required", nil)
	}
	for _, rec := range []*httptest.ResponseRecorder{
		create("SAILS"),
		send(t, e, http.MethodPatch, path, map[string]any{"name": sails["name"]}),
	} {
		expectRefusal(t, rec, http.StatusConflict, "group_name_taken", "A group with this name already exists", nil)
	}
	for _, method := range []string{http.MethodPut, http.MethodDelete} {
		expectRefusal(t, send(t, e, method, "/api/groups/999", map[string]any{"name": "x"}),
			http.StatusNotFound, "group_not_found", "Group not found", nil)
	}
}

func TestRefusalCodes_Equipment(t *testing.T) {
	e, _, _ := newTestServer(t)
	create := func(body map[string]any) *httptest.ResponseRecorder {
		return send(t, e, http.MethodPost, "/api/spaces/my-space/equipments", body)
	}
	eq := expectJSON(t, create(map[string]any{"name": "Engine"}), http.StatusCreated, "create an equipment")
	path := "/api/equipments/" + itoa(int(eq["id"].(float64)))
	tomorrow := time.Now().AddDate(0, 0, 3).Format(time.DateOnly)

	for _, c := range []struct {
		fields        map[string]any
		code, message string
	}{
		{map[string]any{"name": "  "}, "name_required", "Name is required"},
		{map[string]any{"name": "Engine", "hours": -1}, "hours_negative", "Hours cannot be negative"},
		{map[string]any{"name": "Engine", "tracks_hours": true, "hours": -1}, "hours_negative", "Hours cannot be negative"},
		{map[string]any{"name": "Engine", "group_id": 999}, "group_not_found", "Group not found"},
		{map[string]any{"name": "Engine", "decommissioned_at": tomorrow},
			"decommissioning_future", "Decommissioning date cannot be in the future"},
		{map[string]any{"name": "Engine", "commissioned_at": "2020-01-02", "decommissioned_at": "2020-01-01"},
			"decommissioning_before_commissioning", "Decommissioning date cannot be before the commissioning date"},
	} {
		expectRefusal(t, create(c.fields), http.StatusBadRequest, c.code, c.message, nil)
		expectRefusal(t, send(t, e, http.MethodPut, path, c.fields), http.StatusBadRequest, c.code, c.message, nil)
		if _, reading := c.fields["hours"]; !reading {
			expectRefusal(t, send(t, e, http.MethodPatch, path, c.fields), http.StatusBadRequest, c.code, c.message, nil)
		}
	}
	for _, method := range []string{http.MethodGet, http.MethodPut, http.MethodDelete} {
		expectRefusal(t, send(t, e, method, "/api/equipments/999", map[string]any{"name": "x"}),
			http.StatusNotFound, "equipment_not_found", "Equipment not found", nil)
	}
}

func TestRefusalCodes_Readings(t *testing.T) {
	e, h, _ := newTestServer(t)
	tracked := seedHourEquipment(t, h, 200, time.Hour)
	untracked := seedEquipment(t, h)
	reading := func(id int, path string, hours float64) *httptest.ResponseRecorder {
		return send(t, e, http.MethodPut, "/api/equipments/"+itoa(id)+path, map[string]any{"hours": hours})
	}

	expectRefusal(t, reading(tracked, "/hours", 150), http.StatusBadRequest,
		"reading_lower", "hours cannot be lower than the current reading (200 h)", map[string]any{"current": 200.0})
	for _, path := range []string{"/hours", "/hours/correction"} {
		expectRefusal(t, reading(untracked, path, 5), http.StatusBadRequest,
			"hours_not_tracked", "equipment does not track hours", nil)
		expectRefusal(t, reading(tracked, path, -1), http.StatusBadRequest,
			"hours_negative", "Hours cannot be negative", nil)
	}
	expectRefusal(t, send(t, e, http.MethodPatch, "/api/equipments/"+itoa(tracked), map[string]any{"hours": 300}),
		http.StatusBadRequest, "reading_not_first",
		"hours is only the first reading of an hour-meter being turned on: nothing was changed. A later reading is raised or confirmed on its own, and a wrong one is corrected in the app.", nil)

	batch := expectJSON(t, send(t, e, http.MethodPost, "/api/spaces/my-space/interventions/batch", map[string]any{"interventions": []any{
		map[string]any{"equipment_id": tracked, "exceptional_label": "Repair", "date": "2020-01-01", "hours_at": 210},
	}}), http.StatusCreated, "batch")
	expectJSON(t, send(t, e, http.MethodPut, "/api/equipments/"+itoa(tracked), map[string]any{"name": "Engine", "tracks_hours": false}), http.StatusOK, "turn off")
	expectRefusal(t, send(t, e, http.MethodPost, "/api/spaces/my-space/interventions/undo", batch["undo"]),
		http.StatusBadRequest, "hours_not_tracked", "equipment does not track hours", nil)
}

func TestRefusalCodes_ReadingRaisedMeanwhile(t *testing.T) {
	_, h, _ := newTestServer(t)
	id := seedHourEquipment(t, h, 200, time.Hour)
	stale := 10.0
	err := hourmeter.Confirm(h.DB, &models.Equipment{ID: id, TracksHours: true, Hours: &stale}, 50)

	var refused *apierror.Error
	if !errors.As(err, &refused) {
		t.Fatalf("got %v, want a refusal", err)
	}
	if refused.Code != "reading_lower" || refused.Error() != "hours cannot be lower than the current reading" ||
		!reflect.DeepEqual(refused.Params, apierror.Params{"current": 200.0}) {
		t.Errorf("got %q %q %v", refused.Code, refused.Error(), refused.Params)
	}
}

func TestRefusalCodes_Replacements(t *testing.T) {
	f := newReplacementFixture(t, 1491)
	path := "/api/spaces/my-space/interventions"
	logged := func(body map[string]any) *httptest.ResponseRecorder { return send(t, f.e, http.MethodPost, path, body) }

	f.log(f.work("2013-01-01", 1300))
	f.log(f.work("2013-06-10", 1380))
	expectRefusal(t, logged(f.replacement("2014-05-27", 1200, 0)), http.StatusBadRequest, "replacement_strands_readings",
		"2 interventions of this equipment have readings outside the counter period this replacement would give them", map[string]any{"count": 2.0})
	expectRefusal(t, logged(f.replacement("2014-05-27", 1350, 0)), http.StatusBadRequest, "replacement_strands_readings",
		"1 intervention of this equipment has a reading outside the counter period this replacement would give it", map[string]any{"count": 1.0})
	expectRefusal(t, logged(f.replacement("2014-05-27", 1434, -1)), http.StatusBadRequest,
		"hours_negative", "Hours cannot be negative", nil)
	expectRefusal(t, logged(f.work("2015-01-01", -1)), http.StatusBadRequest,
		"hours_negative", "Hours cannot be negative", nil)

	first := f.log(f.replacement("2014-05-27", 1434, 5))
	f.log(f.replacement("2018-01-01", 900.5, 0))
	expectRefusal(t, logged(f.replacement("2014-05-27", 10, 0)), http.StatusBadRequest, "replacement_date_taken",
		"This equipment already has an hour-meter replacement on that date", nil)

	below := map[string]any{"hours": 5.0, "date": "2014-05-27"}
	above := map[string]any{"hours": 900.5, "date": "2018-01-01"}
	const belowText = "Hours cannot be below 5 h, the new counter's first reading at the hour-meter replacement of 2014-05-27"
	const aboveText = "Hours cannot be above 900.5 h, the old counter's last reading at the hour-meter replacement of 2018-01-01"
	expectRefusal(t, logged(f.work("2015-01-01", 4)), http.StatusBadRequest, "hours_below_new_counter", belowText, below)
	expectRefusal(t, logged(f.work("2017-01-01", 901)), http.StatusBadRequest, "hours_above_old_counter", aboveText, above)
	expectRefusal(t, send(t, f.e, http.MethodPut, replacementPath(first), f.replacement("2014-05-27", 1434, -1)),
		http.StatusBadRequest, "hours_negative", "Hours cannot be negative", nil)

	for _, c := range []struct {
		job           map[string]any
		code, message string
		params        map[string]any
	}{
		{f.work("2015-01-01", -1), "hours_negative", "Hours cannot be negative", nil},
		{f.work("2015-01-01", 4), "hours_below_new_counter", belowText, below},
	} {
		rec := send(t, f.e, http.MethodPost, path+"/batch", map[string]any{"interventions": []any{f.work("2015-01-01", 40), c.job}})
		expectRefusal(t, rec, http.StatusBadRequest, c.code, c.message, c.params)
		if got := expectJSON(t, rec, http.StatusBadRequest, "batch"); got["index"] != 1.0 {
			t.Errorf("index = %v, want 1", got["index"])
		}
	}

	expectJSON(t, send(t, f.e, http.MethodPut, "/api/equipments/"+itoa(f.eq), map[string]any{"name": "Engine", "tracks_hours": false}), http.StatusOK, "turn off")
	expectRefusal(t, logged(f.replacement("2020-01-01", 50, 0)), http.StatusBadRequest, "replacement_untracked",
		"An hour-meter replacement needs an equipment that tracks hours", nil)
}

func TestRefusalCodes_Tasks(t *testing.T) {
	e, h, _ := newTestServer(t)
	tracked := seedHourEquipment(t, h, 200, time.Hour)
	untracked := seedEquipment(t, h)
	create := func(body map[string]any) *httptest.ResponseRecorder {
		return send(t, e, http.MethodPost, "/api/spaces/my-space/tasks", body)
	}
	task := expectJSON(t, create(map[string]any{"equipment_id": untracked, "name": "Grease", "months_interval": 6}), http.StatusCreated, "create a task")
	path := "/api/tasks/" + itoa(int(task["id"].(float64)))

	const untrackedText = "hours_interval requires the equipment to have hour-meter tracking enabled"
	const noIntervalText = "at least one of hours_interval or months_interval must be set"
	for _, c := range []struct {
		fields        map[string]any
		code, message string
		params        map[string]any
	}{
		{map[string]any{"name": "  "}, "name_required", "Name is required", nil},
		{map[string]any{"months_interval": nil}, "task_interval_required", noIntervalText, nil},
		{map[string]any{"months_interval": 0}, "months_interval_too_small", "months_interval must be at least 1", map[string]any{"min": 1.0}},
		{map[string]any{"equipment_id": tracked, "hours_interval": 0}, "hours_interval_too_small", "hours_interval must be at least 1", map[string]any{"min": 1.0}},
		{map[string]any{"hours_interval": 100}, "hours_interval_untracked", untrackedText, nil},
		{map[string]any{"equipment_id": 999}, "equipment_not_found", "equipment not found", nil},
	} {
		body := map[string]any{"equipment_id": untracked, "name": "Grease", "months_interval": 6}
		maps.Copy(body, c.fields)
		expectRefusal(t, create(body), http.StatusBadRequest, c.code, c.message, c.params)
		if body["equipment_id"] != tracked {
			expectRefusal(t, send(t, e, http.MethodPut, path, body), http.StatusBadRequest, c.code, c.message, c.params)
		}
	}
	expectRefusal(t, send(t, e, http.MethodPatch, path, map[string]any{"hours_interval": 100}), http.StatusBadRequest,
		"hidden_hours_interval", "hours_interval cannot be changed while the equipment does not track hours", nil)

	for _, r := range []struct {
		method, path string
		body         any
	}{
		{http.MethodGet, "/api/tasks/999", nil},
		{http.MethodPut, "/api/tasks/999", map[string]any{"equipment_id": untracked, "name": "x", "months_interval": 1}},
		{http.MethodPatch, "/api/tasks/999", map[string]any{"name": "x"}},
		{http.MethodDelete, "/api/tasks/999", nil},
		{http.MethodGet, "/api/tasks/999/interventions", nil},
		{http.MethodPut, "/api/tasks/999/set-aside", map[string]any{"reason": "part"}},
		{http.MethodDelete, "/api/tasks/999/set-aside", nil},
	} {
		expectRefusal(t, send(t, e, r.method, r.path, r.body), http.StatusNotFound, "task_not_found", "Task not found", nil)
	}
}

func TestRefusalCodes_TaskBatch(t *testing.T) {
	e, h, _ := newTestServer(t)
	eq := seedEquipment(t, h)
	create := func(tasks ...any) *httptest.ResponseRecorder {
		return send(t, e, http.MethodPost, "/api/spaces/my-space/tasks/batch",
			map[string]any{"tasks": tasks, "refuse_duplicate_names": true})
	}
	named := func(name string) map[string]any {
		return map[string]any{"equipment_id": eq, "name": name, "months_interval": 6}
	}
	expectJSON(t, create(named("Grease")), http.StatusCreated, "create a task")

	many := make([]any, 101)
	for i := range many {
		many[i] = named(fmt.Sprint(i))
	}
	for _, rec := range []*httptest.ResponseRecorder{create(), create(many...)} {
		expectRefusal(t, rec, http.StatusBadRequest, "tasks_count", "tasks must list 1 to 100 tasks",
			map[string]any{"min": 1.0, "max": 100.0})
	}

	rec := create(named("grease"), named("Oil"), named("oil"), map[string]any{"equipment_id": eq, "name": " "})
	expectRefusal(t, rec, http.StatusBadRequest, "tasks_refused", "Some tasks are refused: nothing is created", nil)
	var got struct {
		Refusals []struct {
			Index  int            `json:"index"`
			Error  string         `json:"error"`
			Code   string         `json:"code"`
			Params map[string]any `json:"params"`
		} `json:"refusals"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	want := []struct {
		index   int
		code    string
		message string
		params  map[string]any
	}{
		{0, "task_name_taken", "This equipment already has a task with this name", nil},
		{2, "task_name_twice", "This name is twice in the list, first at place 1", map[string]any{"place": 1.0}},
		{3, "name_required", "Name is required", nil},
	}
	if len(got.Refusals) != len(want) {
		t.Fatalf("refusals = %+v, want %d", got.Refusals, len(want))
	}
	for i, w := range want {
		r := got.Refusals[i]
		expectListedInContract(t, w.code, w.params)
		if r.Index != w.index || r.Code != w.code || r.Error != w.message || !reflect.DeepEqual(r.Params, w.params) {
			t.Errorf("refusal %d = %+v, want %+v", i, r, w)
		}
	}
}

func TestRefusalCodes_SetAside(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	eq := seedEquipment(t, h)
	task := seedTask(t, h, eq)
	path := "/api/tasks/" + itoa(task) + "/set-aside"
	today := h.Now().UTC()
	put := func(body map[string]any) *httptest.ResponseRecorder { return send(t, e, http.MethodPut, path, body) }

	for _, c := range []struct {
		fields        map[string]any
		code, message string
		params        map[string]any
	}{
		{map[string]any{"reason": "other", "note": " "}, "set_aside_note_required", "Say what the task needs", nil},
		{map[string]any{"note": strings.Repeat("a", 101)}, "set_aside_note_too_long",
			"note is longer than 100 characters", map[string]any{"max": 100.0}},
		{map[string]any{"until": today.Format(time.DateOnly)}, "set_aside_until_past", "until must be after today", nil},
		{map[string]any{"since": today.AddDate(0, 0, 1).Format(time.DateOnly)}, "set_aside_since_future",
			"since cannot be after today", nil},
	} {
		body := map[string]any{"reason": "part"}
		maps.Copy(body, c.fields)
		expectRefusal(t, put(body), http.StatusBadRequest, c.code, c.message, c.params)
	}

	expectJSON(t, send(t, e, http.MethodPut, "/api/equipments/"+itoa(eq),
		map[string]any{"name": "Engine", "decommissioned_at": today.AddDate(0, 0, -1).Format(time.DateOnly)}),
		http.StatusOK, "decommission")
	expectRefusal(t, put(map[string]any{"reason": "part"}), http.StatusBadRequest,
		"equipment_out_of_service", "The equipment is out of service", nil)
}

func TestRefusalCodes_Undo(t *testing.T) {
	e, h, _ := newTestServer(t)
	tracked := seedHourEquipment(t, h, 200, time.Hour)
	task := seedTask(t, h, tracked)
	const path = "/api/spaces/my-space/interventions"
	batch := expectJSON(t, send(t, e, http.MethodPost, path+"/batch", map[string]any{"interventions": []any{
		map[string]any{"task_id": task, "date": "2020-01-01", "hours_at": 210},
	}}), http.StatusCreated, "batch")
	undo := batch["undo"].(map[string]any)
	with := func(key string, entry map[string]any) map[string]any {
		changed := maps.Clone(undo)
		changed[key] = []any{entry}
		return changed
	}
	post := func(token any) *httptest.ResponseRecorder { return send(t, e, http.MethodPost, path+"/undo", token) }
	first := func(key string) map[string]any { return maps.Clone(undo[key].([]any)[0].(map[string]any)) }

	gone := first("tasks")
	gone["id"] = 999
	expectRefusal(t, post(with("tasks", gone)), http.StatusNotFound, "task_not_found", "Task not found", nil)
	foreign := first("equipments")
	foreign["id"] = 999
	expectRefusal(t, post(with("equipments", foreign)), http.StatusNotFound, "equipment_not_found", "Equipment not found", nil)
	negative := first("equipments")
	negative["before"] = map[string]any{"hours": -1, "hours_updated_at": "2020-01-01T00:00:00Z"}
	expectRefusal(t, post(with("equipments", negative)), http.StatusBadRequest, "hours_negative", "Hours cannot be negative", nil)

	expectJSON(t, send(t, e, http.MethodPut, "/api/equipments/"+itoa(tracked)+"/hours", map[string]any{"hours": 300}),
		http.StatusOK, "raise the reading")
	expectRefusal(t, post(undo), http.StatusConflict, "changed_since", "Something changed since", nil)
}

func TestRefusalCodes_Interventions(t *testing.T) {
	e, h, _ := newTestServer(t)
	eq := seedEquipment(t, h)
	task := seedTask(t, h, eq)
	const path = "/api/spaces/my-space/interventions"
	work := map[string]any{"equipment_id": eq, "exceptional_label": "Repair", "date": "2020-01-01"}
	logged := expectJSON(t, send(t, e, http.MethodPost, path, work), http.StatusCreated, "log")
	one := "/api/interventions/" + itoa(int(logged["id"].(float64)))
	future := time.Now().AddDate(0, 0, 3).Format(time.DateOnly)
	const futureText = "intervention date cannot be in the future"
	const taskText = "equipment_id of an intervention on a task is the task's: change task_id instead"

	for _, c := range []struct {
		fields        map[string]any
		code, message string
	}{
		{map[string]any{"date": future}, "intervention_date_future", futureText},
		{map[string]any{"equipment_id": 999}, "equipment_not_found", "equipment not found"},
		{map[string]any{"task_id": 999, "exceptional_label": nil}, "task_not_found", "task not found"},
	} {
		body := maps.Clone(work)
		maps.Copy(body, c.fields)
		expectRefusal(t, send(t, e, http.MethodPost, path, body), http.StatusBadRequest, c.code, c.message, nil)
		expectRefusal(t, send(t, e, http.MethodPut, one, body), http.StatusBadRequest, c.code, c.message, nil)
		expectRefusal(t, send(t, e, http.MethodPatch, one, c.fields), http.StatusBadRequest, c.code, c.message, nil)
		rec := send(t, e, http.MethodPost, path+"/batch", map[string]any{"interventions": []any{work, body}})
		expectRefusal(t, rec, http.StatusBadRequest, c.code, c.message, nil)
		if got := expectJSON(t, rec, http.StatusBadRequest, "batch"); got["index"] != 1.0 {
			t.Errorf("index = %v, want 1", got["index"])
		}
	}

	onTask := expectJSON(t, send(t, e, http.MethodPost, path, map[string]any{"task_id": task, "date": "2020-01-01"}),
		http.StatusCreated, "log on the task")
	expectRefusal(t, send(t, e, http.MethodPatch, "/api/interventions/"+itoa(int(onTask["id"].(float64))), map[string]any{"equipment_id": 999}),
		http.StatusBadRequest, "task_equipment_fixed", taskText, nil)
	expectRefusal(t, send(t, e, http.MethodPost, path+"/batch", map[string]any{
		"interventions":          []any{map[string]any{"task_id": task, "equipment_id": 999, "date": "2020-01-01"}},
		"refuse_other_equipment": true,
	}), http.StatusBadRequest, "task_equipment_fixed", taskText, nil)

	many := make([]any, 51)
	for i := range many {
		many[i] = work
	}
	for _, jobs := range [][]any{{}, many} {
		expectRefusal(t, send(t, e, http.MethodPost, path+"/batch", map[string]any{"interventions": jobs}),
			http.StatusBadRequest, "jobs_count", "interventions must list 1 to 50 jobs", map[string]any{"min": 1.0, "max": 50.0})
	}

	for _, method := range []string{http.MethodGet, http.MethodPut, http.MethodPatch, http.MethodDelete} {
		expectRefusal(t, send(t, e, method, "/api/interventions/999", work),
			http.StatusNotFound, "intervention_not_found", "Intervention not found", nil)
	}
}

func TestRefusalCodes_Uploads(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	invID := seedIntervention(t, h, eqID, seedTask(t, h, eqID))
	text := []byte("not a picture")

	expectRefusal(t, uploadPhoto(t, e, invID, "a.png", text), http.StatusUnsupportedMediaType,
		"photo_type_not_allowed", "only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed", nil)
	expectRefusal(t, uploadPhoto(t, e, invID, "a.heic", []byte("\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heicgarbage")),
		http.StatusUnsupportedMediaType, "photo_unreadable", "this photo could not be read", nil)
	expectRefusal(t, uploadEquipmentPhoto(t, e, eqID, "big.heic", heicTestFile(t, "over50mp.heic")),
		http.StatusRequestEntityTooLarge, "photo_too_many_pixels", "the photo has more than 50 megapixels",
		map[string]any{"max": 50.0})
	expectRefusal(t, uploadPhoto(t, e, invID, "a.png", make([]byte, 10<<20+1)), http.StatusRequestEntityTooLarge,
		"file_too_large", "file exceeds the 10 MB limit", map[string]any{"max": 10.0})
	expectRefusal(t, uploadPhoto(t, e, invID, "a.png", make([]byte, 11<<20+1)), http.StatusRequestEntityTooLarge,
		"file_too_large", "file exceeds the 10 MB limit", map[string]any{"max": 10.0})
	expectRefusal(t, uploadDoc(t, e, eqID, "a.pdf", make([]byte, 51<<20)), http.StatusRequestEntityTooLarge,
		"file_too_large", "file exceeds the 50 MB limit", map[string]any{"max": 50.0})
	expectRefusal(t, do(e, http.MethodDelete, "/api/equipments/"+itoa(eqID)+"/files/none.pdf", nil),
		http.StatusNotFound, "file_not_found", "File not found", nil)
}

func TestRefusalCodes_Shared(t *testing.T) {
	e, h, _ := newTestServer(t)
	huge := []byte(`{"name":"` + strings.Repeat("x", 1<<20) + `"}`)
	post := func(path string, body []byte, header ...string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(body))
		req.RemoteAddr = localClient
		req.Header.Set("Content-Type", "application/json")
		for i := 0; i+1 < len(header); i += 2 {
			req.Header.Set(header[i], header[i+1])
		}
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		return rec
	}
	crossSite := []string{"Sec-Fetch-Site", "cross-site"}
	unchanged := func(rec *httptest.ResponseRecorder, body string) {
		t.Helper()
		if got := strings.TrimSpace(rec.Body.String()); got != body {
			t.Errorf("/mcp answered %s, want %s", got, body)
		}
	}

	expectRefusal(t, post("/api/spaces/my-space/equipments", huge), http.StatusRequestEntityTooLarge,
		"request_too_large", "the request is too large: at most 1 MB", map[string]any{"max": 1.0})
	expectRefusal(t, post("/api/spaces/my-space/equipments", []byte(`{}`), crossSite...), http.StatusForbidden,
		"cross_site", "Request refused: it comes from another site.", nil)
	unchanged(post("/mcp", huge), `{"error":"the request is too large: at most 1 MB"}`)
	unchanged(post("/mcp", []byte(`{}`), crossSite...), `{"error":"Request refused: it comes from another site."}`)

	seedAccount(t, h, "alice", goodPassword, true)
	for _, path := range []string{"/api/spaces", "/api/session", "/api/session/second-factor"} {
		method := http.MethodGet
		var body any
		if path == "/api/session/second-factor" {
			method, body = http.MethodPost, map[string]string{"code": "000000"}
		}
		expectRefusal(t, do(e, method, path, body), http.StatusUnauthorized, "sign_in_required", "sign in required", nil)
	}
}

func TestRefusalCodes_Photos(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	invID := seedIntervention(t, h, eqID, seedTask(t, h, eqID))
	base := "/api/equipments/" + itoa(eqID)
	photo := decodePutFile(t, uploadEquipmentPhoto(t, e, eqID, "a.png", pngBytes))

	for _, from := range []any{"/api/equipments/999/photo/a.png", base + "/photo/none.png", 3} {
		expectRefusal(t, do(e, http.MethodPut, base+"/photo", map[string]any{"from": from}), http.StatusBadRequest,
			"photo_not_on_equipment", "Photo not found on this equipment", nil)
	}
	expectRefusal(t, putPhotoOrder(t, e, eqID, photo.Name, "none.png"), http.StatusConflict,
		"photos_changed", "The photos have changed. Close and try again.", nil)

	source := decode[map[string]any](t, uploadPhoto(t, e, invID, "b.png", pngBytes), http.StatusCreated)
	expectRefusal(t, do(e, http.MethodPost, "/api/interventions/"+itoa(invID)+"/files/"+source["name"].(string)+"/copy",
		map[string]any{"intervention_ids": []int{999}}), http.StatusBadRequest,
		"intervention_not_found", "intervention not found", nil)
}

func TestRefusalCodes_Search(t *testing.T) {
	e, _, _ := newTestServer(t)
	search := func(q string) *httptest.ResponseRecorder {
		return do(e, http.MethodGet, "/api/spaces/my-space/search?q="+q, nil)
	}

	expectRefusal(t, search("a"), http.StatusBadRequest,
		"search_too_short", "Type at least 2 characters", map[string]any{"min": 2.0})
	expectRefusal(t, search(strings.Repeat("a", 101)), http.StatusBadRequest,
		"search_too_long", "Type at most 100 characters", map[string]any{"max": 100.0})
}
