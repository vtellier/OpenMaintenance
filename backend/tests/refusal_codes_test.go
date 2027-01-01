package tests

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
)

func expectRefusal(t *testing.T, rec *httptest.ResponseRecorder, status int, code, message string, params map[string]any) {
	t.Helper()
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
