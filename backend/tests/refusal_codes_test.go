package tests

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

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
