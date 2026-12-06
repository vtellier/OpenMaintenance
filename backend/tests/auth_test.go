package tests

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/accounts"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
)

const goodPassword = "correct horse battery"

// do sends a request with an optional JSON body and cookies.
func do(e *echo.Echo, method, path string, body any, cookies ...*http.Cookie) *httptest.ResponseRecorder {
	var r *bytes.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		r = bytes.NewReader(b)
	} else {
		r = bytes.NewReader(nil)
	}
	req := httptest.NewRequest(method, path, r)
	if body != nil {
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	}
	for _, c := range cookies {
		req.AddCookie(c)
	}
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

// seedAccount creates an account whose password is already chosen.
func seedAccount(t *testing.T, h *handlers.Handler, username, password string, admin bool) db.Account {
	t.Helper()
	acc, _, err := db.AddAccount(h.DB, username, admin, time.Now())
	if err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	hash, err := accounts.HashPassword(password)
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	if _, err := h.DB.Exec(`UPDATE accounts SET password_hash = ? WHERE id = ?`, hash, acc.ID); err != nil {
		t.Fatalf("set password: %v", err)
	}
	return acc
}

func sessionCookie(t *testing.T, rec *httptest.ResponseRecorder) *http.Cookie {
	t.Helper()
	for _, c := range rec.Result().Cookies() {
		if c.Name == "om_session" {
			return c
		}
	}
	t.Fatalf("no om_session cookie in the response (%d %s)", rec.Code, rec.Body.String())
	return nil
}

func signIn(t *testing.T, e *echo.Echo, username, password string) *http.Cookie {
	t.Helper()
	rec := do(e, http.MethodPost, "/api/session", map[string]string{"username": username, "password": password})
	if rec.Code != http.StatusNoContent {
		t.Fatalf("sign in: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	return sessionCookie(t, rec)
}

func errorOf(t *testing.T, rec *httptest.ResponseRecorder) string {
	t.Helper()
	var b struct {
		Error string `json:"error"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &b); err != nil {
		t.Fatalf("body is not an error object: %q", rec.Body.String())
	}
	return b.Error
}

// Issue #45: an instance with no account is open.
func TestSession_OpenInstanceSaysSoAndServesEverything(t *testing.T) {
	e, _, _ := newTestServer(t)

	rec := do(e, http.MethodGet, "/api/session", nil)
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"open":true}` {
		t.Fatalf("GET /api/session: got %d %s, want 200 {\"open\":true}", rec.Code, rec.Body.String())
	}
	if rec := do(e, http.MethodGet, "/api/equipments", nil); rec.Code != http.StatusOK {
		t.Fatalf("GET /api/equipments: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// Issue #45: once an account exists, every /api route but the public ones
// answers 401 without a valid session, at once, even while the server runs.
func TestGate_AnswersSignInRequiredOnceAnAccountExists(t *testing.T) {
	e, h, _ := newTestServer(t)
	if rec := do(e, http.MethodGet, "/api/equipments", nil); rec.Code != http.StatusOK {
		t.Fatalf("before the account: expected 200, got %d", rec.Code)
	}

	seedAccount(t, h, "alice", goodPassword, true)

	for _, tc := range []struct{ method, path string }{
		{http.MethodGet, "/api/equipments"},
		{http.MethodPost, "/api/equipments"},
		{http.MethodGet, "/api/backups"},
		{http.MethodGet, "/api/update-status"},
		{http.MethodDelete, "/api/session"},
		{http.MethodPut, "/api/account/password"},
		{http.MethodGet, "/api/nope"}, // no route: not told apart from the others
	} {
		rec := do(e, tc.method, tc.path, nil)
		if rec.Code != http.StatusUnauthorized || errorOf(t, rec) != "sign in required" {
			t.Errorf("%s %s: got %d %s, want 401 sign in required", tc.method, tc.path, rec.Code, rec.Body.String())
		}
	}
}

func TestGate_PublicRoutesStayPublic(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)

	if rec := do(e, http.MethodGet, "/api/version", nil); rec.Code != http.StatusOK {
		t.Errorf("GET /api/version: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	// Not signed in: GET /api/session says 401, as the route's own answer.
	if rec := do(e, http.MethodGet, "/api/session", nil); rec.Code != http.StatusUnauthorized {
		t.Errorf("GET /api/session: expected 401, got %d (%s)", rec.Code, rec.Body.String())
	}
	// The other public routes reach their handler: not the gate's 401 "sign in required".
	for _, tc := range []struct{ method, path string }{
		{http.MethodPost, "/api/session"},
		{http.MethodPost, "/api/set-password/lookup"},
		{http.MethodPost, "/api/set-password"},
	} {
		rec := do(e, tc.method, tc.path, map[string]string{})
		if rec.Code == http.StatusUnauthorized && errorOf(t, rec) == "sign in required" {
			t.Errorf("%s %s: stopped by the gate", tc.method, tc.path)
		}
	}
}

// Issue #45: signing in sets the session cookie, and the cookie opens the app.
func TestSignIn_SetsTheSessionCookieThatOpensTheApp(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)

	// Any case of the username is read as the account's.
	rec := do(e, http.MethodPost, "/api/session", map[string]string{"username": "ALICE", "password": goodPassword})
	if rec.Code != http.StatusNoContent {
		t.Fatalf("sign in: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	c := sessionCookie(t, rec)
	if !c.HttpOnly || c.SameSite != http.SameSiteStrictMode || c.Path != "/" {
		t.Errorf("cookie attributes: HttpOnly=%v SameSite=%v Path=%q, want HttpOnly, Strict, /", c.HttpOnly, c.SameSite, c.Path)
	}
	if c.Secure {
		t.Errorf("cookie is Secure although the request came over plain HTTP")
	}
	if want := 90 * 24 * 60 * 60; c.MaxAge != want {
		t.Errorf("Max-Age = %d, want %d (90 days)", c.MaxAge, want)
	}
	if len(c.Value) != 43 { // 32 bytes in base64url
		t.Errorf("token %q is not 32 bytes in base64url", c.Value)
	}

	if rec := do(e, http.MethodGet, "/api/equipments", nil, c); rec.Code != http.StatusOK {
		t.Errorf("GET /api/equipments with the cookie: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	rec = do(e, http.MethodGet, "/api/session", nil, c)
	want := `{"account":{"admin":true,"username":"alice"},"open":false}`
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != want {
		t.Errorf("GET /api/session: got %d %s, want 200 %s", rec.Code, rec.Body.String(), want)
	}
}

func TestSignIn_StoresOnlyAHashOfTheToken(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	c := signIn(t, e, "alice", goodPassword)

	var n int
	if err := h.DB.QueryRow(`SELECT COUNT(*) FROM sessions WHERE token_hash = ?`, c.Value).Scan(&n); err != nil || n != 0 {
		t.Fatalf("the token itself is stored (n=%d, err=%v)", n, err)
	}
	if err := h.DB.QueryRow(`SELECT COUNT(*) FROM sessions WHERE token_hash = ?`, accounts.HashToken(c.Value)).Scan(&n); err != nil || n != 1 {
		t.Fatalf("the token's hash is not stored (n=%d, err=%v)", n, err)
	}
}
