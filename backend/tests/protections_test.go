package tests

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
)

// sendWith is do with request headers.
func sendWith(e *echo.Echo, method, path, body string, headers map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

// Issue #45: on every instance, open or not, a POST, PUT or DELETE that a
// browser sends from another site is refused with 403.
func TestCrossOrigin_RefusesUnsafeRequestsFromOtherSites(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	for name, tc := range map[string]struct {
		method, path string
		headers      map[string]string
		want         int
	}{
		"POST, cross-site":                {http.MethodPost, "/api/equipments", map[string]string{"Sec-Fetch-Site": "cross-site"}, http.StatusForbidden},
		"POST, same-site other origin":    {http.MethodPost, "/api/equipments", map[string]string{"Sec-Fetch-Site": "same-site"}, http.StatusForbidden},
		"PUT, cross-site":                 {http.MethodPut, "/api/equipments/" + itoa(id), map[string]string{"Sec-Fetch-Site": "cross-site"}, http.StatusForbidden},
		"DELETE, cross-site":              {http.MethodDelete, "/api/equipments/" + itoa(id), map[string]string{"Sec-Fetch-Site": "cross-site"}, http.StatusForbidden},
		"POST, Origin is another host":    {http.MethodPost, "/api/equipments", map[string]string{"Origin": "https://evil.example"}, http.StatusForbidden},
		"POST, same-origin":               {http.MethodPost, "/api/equipments", map[string]string{"Sec-Fetch-Site": "same-origin"}, http.StatusCreated},
		"POST, Origin is this host":       {http.MethodPost, "/api/equipments", map[string]string{"Origin": "http://example.com"}, http.StatusCreated},
		"POST, neither header (curl)":     {http.MethodPost, "/api/equipments", nil, http.StatusCreated},
		"GET, cross-site is safe":         {http.MethodGet, "/api/equipments", map[string]string{"Sec-Fetch-Site": "cross-site"}, http.StatusOK},
		"POST, user-initiated navigation": {http.MethodPost, "/api/equipments", map[string]string{"Sec-Fetch-Site": "none"}, http.StatusCreated},
	} {
		rec := sendWith(e, tc.method, tc.path, "", tc.headers)
		if rec.Code != tc.want {
			t.Errorf("%s: got %d (%s), want %d", name, rec.Code, rec.Body.String(), tc.want)
		}
		if tc.want == http.StatusForbidden && errorOf(t, rec) == "" {
			t.Errorf("%s: the 403 has no error message", name)
		}
	}
	if got, err := dbEquipmentCount(h); err != nil || got != 5 {
		t.Errorf("equipments after the refused requests = %d (%v), want 5 (the one seeded and the four allowed POSTs)", got, err)
	}
}

// Issue #45: it holds once sign-in is on too, even with a valid session.
func TestCrossOrigin_RefusesEvenWithAValidSession(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	cookie := signIn(t, e, "alice", goodPassword)

	req := httptest.NewRequest(http.MethodDelete, "/api/session", nil)
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d (%s)", rec.Code, rec.Body.String())
	}
}

func dbEquipmentCount(h *handlers.Handler) (int, error) {
	var n int
	err := h.DB.QueryRow(`SELECT COUNT(*) FROM equipments`).Scan(&n)
	return n, err
}

// post sends a JSON body from a client address, to a target (a path, or a full
// URL to choose the scheme).
func post(e *echo.Echo, method, target, remote, body string, cookies ...*http.Cookie) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = remote
	for _, c := range cookies {
		req.AddCookie(c)
	}
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

const (
	signInBody = `{"username":"alice","password":"` + goodPassword + `"}`
	plainHTTP  = "Use HTTPS to sign in: your password would cross the network unencrypted."
)

// Issue #45: over plain HTTP, a password is accepted only from a private address.
func TestPlainHTTP_PasswordsOnlyFromPrivateAddresses(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)

	for _, addr := range []string{
		"127.0.0.1", "127.5.5.5", "[::1]",
		"10.0.0.1", "10.255.255.255", "172.16.0.1", "172.31.255.255", "192.168.1.1",
		"169.254.1.1", "[fe80::1]", "[febf::1]", "[fc00::1]", "[fdff::1]",
		"100.64.0.1", "100.127.255.255",
		"[::ffff:192.168.1.1]",
	} {
		rec := post(e, http.MethodPost, "/api/session", addr+":50000", signInBody)
		if rec.Code != http.StatusNoContent {
			t.Errorf("from %s: got %d (%s), want 204", addr, rec.Code, rec.Body.String())
		}
	}
	for _, addr := range []string{
		"8.8.8.8", "11.0.0.1", "172.15.255.255", "172.32.0.1", "192.169.0.1", "192.0.2.1",
		"100.63.255.255", "100.128.0.1", "169.253.0.1",
		"[2001:db8::1]", "[fe00::1]", "[fbff::1]", "[fec0::1]", "[::ffff:8.8.8.8]",
	} {
		rec := post(e, http.MethodPost, "/api/session", addr+":50000", signInBody)
		if rec.Code != http.StatusForbidden || errorOf(t, rec) != plainHTTP {
			t.Errorf("from %s: got %d (%s), want 403 %q", addr, rec.Code, rec.Body.String(), plainHTTP)
		}
		if len(rec.Result().Cookies()) != 0 {
			t.Errorf("from %s: a cookie was set", addr)
		}
	}
}

// Issue #45: HTTPS lifts the rule; a forwarded header does not, until trusted
// proxies exist (#227).
func TestPlainHTTP_TLSIsAcceptedAForwardedProtoIsNot(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)

	if rec := post(e, http.MethodPost, "https://example.org/api/session", "8.8.8.8:50000", signInBody); rec.Code != http.StatusNoContent {
		t.Errorf("over TLS from a public address: got %d (%s), want 204", rec.Code, rec.Body.String())
	}

	req := httptest.NewRequest(http.MethodPost, "/api/session", strings.NewReader(signInBody))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.Header.Set("X-Forwarded-Proto", "https")
	req.RemoteAddr = "8.8.8.8:50000"
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Errorf("forwarded proto from a public address: got %d (%s), want 403", rec.Code, rec.Body.String())
	}
}

// Issue #45: auth.allow_insecure_sign_in lifts the rule.
func TestPlainHTTP_AllowInsecureSignInLiftsTheRule(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	h.AllowInsecureSignIn = true

	if rec := post(e, http.MethodPost, "/api/session", "8.8.8.8:50000", signInBody); rec.Code != http.StatusNoContent {
		t.Errorf("got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}

// Issue #45: the rule covers every request that carries a password: signing
// in, a set-password link, Change password.
func TestPlainHTTP_CoversSetPasswordAndChangePassword(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	cookie := signIn(t, e, "alice", goodPassword)
	token := newAccountWithLink(t, h, "bob", time.Now())

	setBody := `{"token":"` + token + `","password":"another long password"}`
	changeBody := `{"current_password":"` + goodPassword + `","new_password":"yet another long password"}`

	if rec := post(e, http.MethodPost, "/api/set-password", "8.8.8.8:50000", setBody); rec.Code != http.StatusForbidden || errorOf(t, rec) != plainHTTP {
		t.Errorf("set-password from a public address: got %d (%s), want 403", rec.Code, rec.Body.String())
	}
	if rec := post(e, http.MethodPut, "/api/account/password", "8.8.8.8:50000", changeBody, cookie); rec.Code != http.StatusForbidden || errorOf(t, rec) != plainHTTP {
		t.Errorf("change password from a public address: got %d (%s), want 403", rec.Code, rec.Body.String())
	}
	// Refused before anything changed: the link still works, the password is unchanged.
	if rec := post(e, http.MethodPost, "/api/set-password", localClient, setBody); rec.Code != http.StatusNoContent {
		t.Errorf("set-password from a private address: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	if rec := post(e, http.MethodPut, "/api/account/password", localClient, changeBody, cookie); rec.Code != http.StatusNoContent {
		t.Errorf("change password from a private address: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}

// Issue #45: the rest of the API is not concerned: the rule is about passwords.
func TestPlainHTTP_OtherRoutesAreNotConcerned(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	cookie := signIn(t, e, "alice", goodPassword)

	if rec := post(e, http.MethodGet, "/api/equipments", "8.8.8.8:50000", "", cookie); rec.Code != http.StatusOK {
		t.Errorf("GET /api/equipments from a public address: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	if rec := post(e, http.MethodDelete, "/api/session", "8.8.8.8:50000", "", cookie); rec.Code != http.StatusNoContent {
		t.Errorf("sign out from a public address: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}
