package tests

import (
	"bytes"
	"encoding/base64"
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
	"golang.org/x/crypto/argon2"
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

// Issue #45: every sign-in failure gets the same answer.
func TestSignIn_EveryFailureGetsTheSameAnswer(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	if _, _, err := db.AddAccount(h.DB, "bob", false, time.Now()); err != nil { // no password chosen yet
		t.Fatal(err)
	}

	for name, body := range map[string]map[string]string{
		"wrong password":     {"username": "alice", "password": "not the password"},
		"unknown username":   {"username": "carol", "password": goodPassword},
		"invalid username":   {"username": "a", "password": goodPassword},
		"no password chosen": {"username": "bob", "password": ""},
		"empty password":     {"username": "alice", "password": ""},
		"password of no one": {"username": "bob", "password": goodPassword},
	} {
		rec := do(e, http.MethodPost, "/api/session", body)
		if rec.Code != http.StatusUnauthorized || errorOf(t, rec) != "Wrong username or password" {
			t.Errorf("%s: got %d %s, want 401 Wrong username or password", name, rec.Code, rec.Body.String())
		}
		if len(rec.Result().Cookies()) != 0 {
			t.Errorf("%s: a cookie was set", name)
		}
	}

	req := httptest.NewRequest(http.MethodPost, "/api/session", strings.NewReader("{not json"))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Errorf("malformed body: expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// Issue #45: a password hashed with older settings is hashed again at the
// next successful sign-in.
func TestSignIn_RehashesAPasswordMadeWithOlderSettings(t *testing.T) {
	e, h, _ := newTestServer(t)
	acc := seedAccount(t, h, "alice", goodPassword, true)
	salt := []byte("0123456789abcdef")
	old := "$argon2id$v=19$m=8192,t=1,p=1$" + base64.RawStdEncoding.EncodeToString(salt) + "$" +
		base64.RawStdEncoding.EncodeToString(argon2.IDKey([]byte(goodPassword), salt, 1, 8192, 1, 32))
	if _, err := h.DB.Exec(`UPDATE accounts SET password_hash = ? WHERE id = ?`, old, acc.ID); err != nil {
		t.Fatal(err)
	}

	signIn(t, e, "alice", goodPassword)

	var hash string
	if err := h.DB.QueryRow(`SELECT password_hash FROM accounts WHERE id = ?`, acc.ID).Scan(&hash); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(hash, "$argon2id$v=19$m=19456,t=2,p=1$") {
		t.Errorf("hash = %q, want the current settings", hash)
	}
	signIn(t, e, "alice", goodPassword) // and it still works
}

// Issue #45: signing out ends this session only, and clears the cookie.
func TestSignOut_EndsThisSessionOnly(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	phone := signIn(t, e, "alice", goodPassword)
	laptop := signIn(t, e, "alice", goodPassword)

	rec := do(e, http.MethodDelete, "/api/session", nil, phone)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("sign out: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	cleared := sessionCookie(t, rec)
	if cleared.MaxAge >= 0 || cleared.Value != "" || cleared.Path != "/" || !cleared.HttpOnly || cleared.SameSite != http.SameSiteStrictMode {
		t.Errorf("cookie not cleared the way it was set: %+v", cleared)
	}

	if rec := do(e, http.MethodGet, "/api/equipments", nil, phone); rec.Code != http.StatusUnauthorized {
		t.Errorf("the signed-out session still works: %d", rec.Code)
	}
	if rec := do(e, http.MethodGet, "/api/equipments", nil, laptop); rec.Code != http.StatusOK {
		t.Errorf("the other session was ended: %d", rec.Code)
	}
}

func TestSignOut_OnAnOpenInstanceIsHarmless(t *testing.T) {
	e, _, _ := newTestServer(t)
	if rec := do(e, http.MethodDelete, "/api/session", nil); rec.Code != http.StatusNoContent {
		t.Errorf("expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// Issue #45: a session lasts 90 days from its last use; using it pushes the
// end back, at most once a day, and the cookie's Max-Age follows.
func TestSession_LastsNinetyDaysFromLastUseAndRenewsOncePerDay(t *testing.T) {
	e, h, _ := newTestServer(t)
	clock := time.Now().UTC().Truncate(time.Second)
	h.Now = func() time.Time { return clock }
	seedAccount(t, h, "alice", goodPassword, true)
	c := signIn(t, e, "alice", goodPassword)
	endOf := func() time.Time {
		var end time.Time
		if err := h.DB.QueryRow(`SELECT expires_at FROM sessions`).Scan(&end); err != nil {
			t.Fatal(err)
		}
		return end
	}
	start := endOf()
	if want := clock.Add(90 * 24 * time.Hour); !start.Equal(want) {
		t.Fatalf("session ends %v, want %v", start, want)
	}

	// Within a day: no write, no new cookie.
	clock = clock.Add(23 * time.Hour)
	rec := do(e, http.MethodGet, "/api/equipments", nil, c)
	if rec.Code != http.StatusOK || len(rec.Result().Cookies()) != 0 || !endOf().Equal(start) {
		t.Errorf("within a day: got %d, %d cookies, end %v (was %v)", rec.Code, len(rec.Result().Cookies()), endOf(), start)
	}

	// A day after the last use: the end moves, the cookie follows.
	clock = clock.Add(2 * time.Hour)
	rec = do(e, http.MethodGet, "/api/equipments", nil, c)
	if want := clock.Add(90 * 24 * time.Hour); rec.Code != http.StatusOK || !endOf().Equal(want) {
		t.Errorf("after a day: got %d, end %v, want %v", rec.Code, endOf(), want)
	}
	renewed := sessionCookie(t, rec)
	if renewed.Value != c.Value || renewed.MaxAge != 90*24*60*60 || !renewed.HttpOnly || renewed.SameSite != http.SameSiteStrictMode {
		t.Errorf("renewed cookie: %+v", renewed)
	}

	// 90 days without use: over.
	clock = clock.Add(90*24*time.Hour + time.Second)
	if rec := do(e, http.MethodGet, "/api/equipments", nil, c); rec.Code != http.StatusUnauthorized {
		t.Errorf("expired session: expected 401, got %d", rec.Code)
	}
}

func TestSession_GarbageCookieIsNotASession(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	for _, v := range []string{"", "x", strings.Repeat("A", 43), "%%%"} {
		rec := do(e, http.MethodGet, "/api/equipments", nil, &http.Cookie{Name: "om_session", Value: v})
		if rec.Code != http.StatusUnauthorized {
			t.Errorf("cookie %q: expected 401, got %d", v, rec.Code)
		}
	}
}

// Issue #45: Change password checks the current password, applies the
// password rules, and ends the account's other sessions.
func TestChangePassword_EndsTheOtherSessionsAndKeepsThisOne(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, false)
	phone := signIn(t, e, "alice", goodPassword)
	laptop := signIn(t, e, "alice", goodPassword)
	bobs := signIn(t, e, "bob", goodPassword)

	const next = "a brand new passphrase"
	rec := do(e, http.MethodPut, "/api/account/password",
		map[string]string{"current_password": goodPassword, "new_password": next}, phone)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("change: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	if rec := do(e, http.MethodGet, "/api/equipments", nil, phone); rec.Code != http.StatusOK {
		t.Errorf("the session in use was ended: %d", rec.Code)
	}
	if rec := do(e, http.MethodGet, "/api/equipments", nil, laptop); rec.Code != http.StatusUnauthorized {
		t.Errorf("the other session still works: %d", rec.Code)
	}
	if rec := do(e, http.MethodGet, "/api/equipments", nil, bobs); rec.Code != http.StatusOK {
		t.Errorf("another account's session was ended: %d", rec.Code)
	}

	if rec := do(e, http.MethodPost, "/api/session", map[string]string{"username": "alice", "password": goodPassword}); rec.Code != http.StatusUnauthorized {
		t.Errorf("the old password still signs in: %d", rec.Code)
	}
	signIn(t, e, "alice", next)
}

func TestChangePassword_RefusesWithTheReasonAs400(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "maintenance.admin", goodPassword, true)
	c := signIn(t, e, "maintenance.admin", goodPassword)

	for name, tc := range map[string]struct {
		current, next, reason string
	}{
		"wrong current password": {"not my password", "a brand new passphrase", "The current password is wrong."},
		"too short":              {goodPassword, "short", accounts.ErrPasswordTooShort.Error()},
		"the username":           {goodPassword, "Maintenance.Admin", accounts.ErrPasswordIsUsername.Error()},
		"too common":             {goodPassword, "passwordpassword", accounts.ErrPasswordTooCommon.Error()},
	} {
		rec := do(e, http.MethodPut, "/api/account/password",
			map[string]string{"current_password": tc.current, "new_password": tc.next}, c)
		if rec.Code != http.StatusBadRequest || errorOf(t, rec) != tc.reason {
			t.Errorf("%s: got %d %s, want 400 %q", name, rec.Code, rec.Body.String(), tc.reason)
		}
	}
	// Nothing changed.
	signIn(t, e, "maintenance.admin", goodPassword)
}

func TestChangePassword_OnAnOpenInstanceIsRefused(t *testing.T) {
	e, _, _ := newTestServer(t)
	rec := do(e, http.MethodPut, "/api/account/password",
		map[string]string{"current_password": goodPassword, "new_password": "a brand new passphrase"})
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("expected 401, got %d (%s)", rec.Code, rec.Body.String())
	}
}
