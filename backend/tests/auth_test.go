package tests

import (
	"bytes"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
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

// localClient is the address requests come from unless a test says otherwise:
// a private one, so that passwords may cross plain HTTP.
const localClient = "127.0.0.1:50000"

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
	req.RemoteAddr = localClient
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
	if rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil); rec.Code != http.StatusOK {
		t.Fatalf("GET /api/spaces/my-space/equipments: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// Issue #45: once an account exists, every /api route but the public ones
// answers 401 without a valid session, at once, even while the server runs.
func TestGate_AnswersSignInRequiredOnceAnAccountExists(t *testing.T) {
	e, h, _ := newTestServer(t)
	if rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil); rec.Code != http.StatusOK {
		t.Fatalf("before the account: expected 200, got %d", rec.Code)
	}

	seedAccount(t, h, "alice", goodPassword, true)

	for _, tc := range []struct{ method, path string }{
		{http.MethodGet, "/api/spaces/my-space/equipments"},
		{http.MethodPost, "/api/spaces/my-space/equipments"},
		{http.MethodGet, "/api/backups"},
		{http.MethodGet, "/api/update-status"},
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
		{http.MethodPost, "/api/invite/lookup"},
		{http.MethodPost, "/api/invite"},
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

	if rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, c); rec.Code != http.StatusOK {
		t.Errorf("GET /api/spaces/my-space/equipments with the cookie: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	rec = do(e, http.MethodGet, "/api/session", nil, c)
	// The second factor's fields came with #236 (off here), mcp_enabled with #371, language/region with #390.
	want := `{"account":{"admin":true,"language":null,"mcp_enabled":true,"recovery_codes_left":null,"region":null,"second_factor":false,"username":"alice"},"open":false}`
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

	i := 0 // each failure comes from its own address: one address waits after 5 (see protections_test.go)
	for name, body := range map[string]map[string]string{
		"wrong password":     {"username": "alice", "password": "not the password"},
		"unknown username":   {"username": "carol", "password": goodPassword},
		"invalid username":   {"username": "a", "password": goodPassword},
		"no password chosen": {"username": "bob", "password": ""},
		"empty password":     {"username": "alice", "password": ""},
		"password of no one": {"username": "bob", "password": goodPassword},
	} {
		i++
		rec := attempt(e, "127.0.0."+itoa(i)+":50000", body["username"], body["password"])
		if rec.Code != http.StatusUnauthorized || errorOf(t, rec) != "Wrong username or password" {
			t.Errorf("%s: got %d %s, want 401 Wrong username or password", name, rec.Code, rec.Body.String())
		}
		if len(rec.Result().Cookies()) != 0 {
			t.Errorf("%s: a cookie was set", name)
		}
	}

	req := httptest.NewRequest(http.MethodPost, "/api/session", strings.NewReader("{not json"))
	req.RemoteAddr = localClient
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

	if rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, phone); rec.Code != http.StatusUnauthorized {
		t.Errorf("the signed-out session still works: %d", rec.Code)
	}
	if rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, laptop); rec.Code != http.StatusOK {
		t.Errorf("the other session was ended: %d", rec.Code)
	}
}

// Issue #229: signing out is public and always clears the cookie, 204, even
// with no session or one that already ended.
func TestSignOut_IsPublicAndAlwaysClearsTheCookie(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	ended := signIn(t, e, "alice", goodPassword)
	if rec := do(e, http.MethodDelete, "/api/session", nil, ended); rec.Code != http.StatusNoContent {
		t.Fatalf("first sign out: got %d (%s)", rec.Code, rec.Body.String())
	}

	tests := []struct {
		name    string
		cookies []*http.Cookie
	}{
		{"no cookie", nil},
		{"a session that already ended", []*http.Cookie{ended}},
		{"a garbage cookie", []*http.Cookie{{Name: "om_session", Value: "garbage"}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rec := do(e, http.MethodDelete, "/api/session", nil, tt.cookies...)
			if rec.Code != http.StatusNoContent {
				t.Fatalf("got %d (%s), want 204", rec.Code, rec.Body.String())
			}
			if cleared := sessionCookie(t, rec); cleared.MaxAge >= 0 || cleared.Value != "" {
				t.Errorf("cookie not cleared: %+v", cleared)
			}
		})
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
	rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, c)
	if rec.Code != http.StatusOK || len(rec.Result().Cookies()) != 0 || !endOf().Equal(start) {
		t.Errorf("within a day: got %d, %d cookies, end %v (was %v)", rec.Code, len(rec.Result().Cookies()), endOf(), start)
	}

	// A day after the last use: the end moves, the cookie follows.
	clock = clock.Add(2 * time.Hour)
	rec = do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, c)
	if want := clock.Add(90 * 24 * time.Hour); rec.Code != http.StatusOK || !endOf().Equal(want) {
		t.Errorf("after a day: got %d, end %v, want %v", rec.Code, endOf(), want)
	}
	renewed := sessionCookie(t, rec)
	if renewed.Value != c.Value || renewed.MaxAge != 90*24*60*60 || !renewed.HttpOnly || renewed.SameSite != http.SameSiteStrictMode {
		t.Errorf("renewed cookie: %+v", renewed)
	}

	// 90 days without use: over.
	clock = clock.Add(90*24*time.Hour + time.Second)
	if rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, c); rec.Code != http.StatusUnauthorized {
		t.Errorf("expired session: expected 401, got %d", rec.Code)
	}
}

func TestSession_GarbageCookieIsNotASession(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	for _, v := range []string{"", "x", strings.Repeat("A", 43), "%%%"} {
		rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, &http.Cookie{Name: "om_session", Value: v})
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

	if rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, phone); rec.Code != http.StatusOK {
		t.Errorf("the session in use was ended: %d", rec.Code)
	}
	if rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, laptop); rec.Code != http.StatusUnauthorized {
		t.Errorf("the other session still works: %d", rec.Code)
	}
	if rec := do(e, http.MethodGet, "/api/spaces", nil, bobs); rec.Code != http.StatusOK {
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

// Issue #45: a wrong current password carries a machine-readable code of its
// own, which no other refusal has.
func TestChangePassword_WrongCurrentPasswordHasACode(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	c := signIn(t, e, "alice", goodPassword)

	for name, tc := range map[string]struct{ current, next, code string }{
		"wrong current password": {"not my password", "a brand new passphrase", "wrong_current_password"},
		"a rule fails":           {goodPassword, "short", "password_too_short"},
	} {
		rec := do(e, http.MethodPut, "/api/account/password",
			map[string]string{"current_password": tc.current, "new_password": tc.next}, c)
		var body map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("%s: %v (%s)", name, err, rec.Body.String())
		}
		got, _ := body["code"].(string)
		if rec.Code != http.StatusBadRequest || got != tc.code {
			t.Errorf("%s: got %d %s, want 400 with code %q", name, rec.Code, rec.Body.String(), tc.code)
		}
	}
}

func TestChangePassword_OnAnOpenInstanceIsRefused(t *testing.T) {
	e, _, _ := newTestServer(t)
	rec := do(e, http.MethodPut, "/api/account/password",
		map[string]string{"current_password": goodPassword, "new_password": "a brand new passphrase"})
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("expected 401, got %d (%s)", rec.Code, rec.Body.String())
	}
}

func newAccountWithLink(t *testing.T, h *handlers.Handler, username string, now time.Time) string {
	t.Helper()
	_, token, err := db.AddAccount(h.DB, username, true, now)
	if err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	return token
}

// Issue #45: a set-password link names its account, without being used up.
func TestSetPasswordLookup_NamesTheAccountOfAValidLink(t *testing.T) {
	e, h, _ := newTestServer(t)
	token := newAccountWithLink(t, h, "Alice", time.Now())

	for i := 0; i < 2; i++ { // looking up does not use the link
		rec := do(e, http.MethodPost, "/api/set-password/lookup", map[string]string{"token": token})
		if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"username":"alice"}` {
			t.Fatalf("lookup: got %d %s, want 200 {\"username\":\"alice\"}", rec.Code, rec.Body.String())
		}
	}
}

func TestSetPasswordLookup_ExpiredOrUnknownLinkIs404(t *testing.T) {
	e, h, _ := newTestServer(t)
	token := newAccountWithLink(t, h, "alice", time.Now().Add(-24*time.Hour-time.Minute))
	if _, err := h.DB.Exec(`UPDATE password_links SET expires_at = ? WHERE token_hash = ?`,
		time.Now().Add(-time.Second).UTC(), accounts.HashToken(token)); err != nil {
		t.Fatal(err)
	}

	for name, tok := range map[string]string{
		"expired":     token,
		"unknown":     strings.Repeat("A", 43),
		"not a token": "nonsense",
		"empty":       "",
	} {
		rec := do(e, http.MethodPost, "/api/set-password/lookup", map[string]string{"token": tok})
		if rec.Code != http.StatusNotFound {
			t.Errorf("%s: expected 404, got %d (%s)", name, rec.Code, rec.Body.String())
		}
	}
}

// Issue #45: using a link sets the password, ends every session of the
// account, uses the link up, and signs this browser in.
func TestSetPassword_ChoosesThePasswordAndSignsIn(t *testing.T) {
	e, h, _ := newTestServer(t)
	token := newAccountWithLink(t, h, "alice", time.Now())

	const pw = "my first passphrase"
	rec := do(e, http.MethodPost, "/api/set-password", map[string]string{"token": token, "password": pw})
	if rec.Code != http.StatusNoContent {
		t.Fatalf("set password: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	c := sessionCookie(t, rec)
	if c.MaxAge != 90*24*60*60 || !c.HttpOnly || c.SameSite != http.SameSiteStrictMode {
		t.Errorf("cookie: %+v", c)
	}
	rec = do(e, http.MethodGet, "/api/session", nil, c)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"username":"alice"`) {
		t.Errorf("not signed in by the cookie: %d %s", rec.Code, rec.Body.String())
	}
	signIn(t, e, "alice", pw)

	// Used once.
	rec = do(e, http.MethodPost, "/api/set-password", map[string]string{"token": token, "password": "another passphrase"})
	if rec.Code != http.StatusNotFound {
		t.Errorf("second use: expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}
	if rec := do(e, http.MethodPost, "/api/set-password/lookup", map[string]string{"token": token}); rec.Code != http.StatusNotFound {
		t.Errorf("lookup after use: expected 404, got %d", rec.Code)
	}
}

func TestSetPassword_EndsEverySessionOfTheAccount(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, false)
	bobs := signIn(t, e, "bob", goodPassword)

	// The reset ends the sessions it finds; a session opened between the
	// reset and the use of the link must end too.
	acc, token, _, err := db.ResetPassword(h.DB, "alice", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	late, _, err := db.CreateSession(h.DB, acc.ID, time.Now())
	if err != nil {
		t.Fatal(err)
	}

	if rec := do(e, http.MethodPost, "/api/set-password", map[string]string{"token": token, "password": "my first passphrase"}); rec.Code != http.StatusNoContent {
		t.Fatalf("set password: %d %s", rec.Code, rec.Body.String())
	}
	if rec := do(e, http.MethodGet, "/api/spaces/my-space/equipments", nil, &http.Cookie{Name: "om_session", Value: late}); rec.Code != http.StatusUnauthorized {
		t.Errorf("a session of the account survived the link: %d", rec.Code)
	}
	if rec := do(e, http.MethodGet, "/api/spaces", nil, bobs); rec.Code != http.StatusOK {
		t.Errorf("another account's session was ended: %d", rec.Code)
	}
}

func TestSetPassword_BreakingARuleIs400AndKeepsTheLink(t *testing.T) {
	e, h, _ := newTestServer(t)
	token := newAccountWithLink(t, h, "maintenance.admin", time.Now())

	for password, reason := range map[string]string{
		"short":             accounts.ErrPasswordTooShort.Error(),
		"Maintenance.Admin": accounts.ErrPasswordIsUsername.Error(),
		"passwordpassword":  accounts.ErrPasswordTooCommon.Error(),
	} {
		rec := do(e, http.MethodPost, "/api/set-password", map[string]string{"token": token, "password": password})
		if rec.Code != http.StatusBadRequest || errorOf(t, rec) != reason {
			t.Errorf("%q: got %d %s, want 400 %q", password, rec.Code, rec.Body.String(), reason)
		}
	}
	if rec := do(e, http.MethodPost, "/api/set-password", map[string]string{"token": token, "password": "my first passphrase"}); rec.Code != http.StatusNoContent {
		t.Errorf("the link did not survive the refusals: %d %s", rec.Code, rec.Body.String())
	}
}

func TestSetPassword_InvalidLinkIs404BeforeAnyPasswordCheck(t *testing.T) {
	e, h, _ := newTestServer(t)
	newAccountWithLink(t, h, "alice", time.Now())
	rec := do(e, http.MethodPost, "/api/set-password", map[string]string{"token": strings.Repeat("A", 43), "password": "x"})
	if rec.Code != http.StatusNotFound {
		t.Errorf("expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// Issue #45: a new link cancels the previous one.
func TestSetPassword_ANewLinkCancelsThePreviousOne(t *testing.T) {
	e, h, _ := newTestServer(t)
	first := newAccountWithLink(t, h, "alice", time.Now())
	_, second, _, err := db.ResetPassword(h.DB, "alice", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if rec := do(e, http.MethodPost, "/api/set-password", map[string]string{"token": first, "password": "my first passphrase"}); rec.Code != http.StatusNotFound {
		t.Errorf("cancelled link: expected 404, got %d", rec.Code)
	}
	if rec := do(e, http.MethodPost, "/api/set-password", map[string]string{"token": second, "password": "my first passphrase"}); rec.Code != http.StatusNoContent {
		t.Errorf("new link: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// Issue #45: expired sessions are deleted at startup, and only then.
func TestInitDB_DeletesExpiredSessionsAtStartup(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "maintenance.db")
	cfg := db.BackupConfig{Enabled: false}
	database, err := db.InitDB(dbPath, "test", cfg)
	if err != nil {
		t.Fatal(err)
	}
	acc, _, err := db.AddAccount(database, "alice", true, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	// One session ended a minute ago, one still has a minute to go.
	for _, ends := range []time.Duration{-time.Minute, time.Minute} {
		if _, _, err := db.CreateSession(database, acc.ID, time.Now().Add(ends-90*24*time.Hour)); err != nil {
			t.Fatal(err)
		}
	}
	count := func(d *sql.DB) (n int) {
		if err := d.QueryRow(`SELECT COUNT(*) FROM sessions`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	database.Close()

	// A server command opens the database without cleaning it.
	cmdDB, err := db.OpenForCommand(dbPath, "test", cfg)
	if err != nil {
		t.Fatal(err)
	}
	if n := count(cmdDB); n != 2 {
		t.Errorf("after a command: %d sessions, want 2", n)
	}
	cmdDB.Close()

	database, err = db.InitDB(dbPath, "test", cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	if n := count(database); n != 1 {
		t.Errorf("after startup: %d sessions, want 1 (the live one)", n)
	}
}

// Issue #229: expired set-password links are deleted at startup with the
// sessions, and only then; a link that is still valid stays.
func TestInitDB_DeletesExpiredSetPasswordLinksAtStartup(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "maintenance.db")
	cfg := db.BackupConfig{Enabled: false}
	database, err := db.InitDB(dbPath, "test", cfg)
	if err != nil {
		t.Fatal(err)
	}
	// alice's link ended a minute ago, bob's has a minute to go.
	_, expiredToken, err := db.AddAccount(database, "alice", true, time.Now().Add(-db.PasswordLinkValidity-time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	_, liveToken, err := db.AddAccount(database, "bob", false, time.Now().Add(-db.PasswordLinkValidity+time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	links := func(d *sql.DB) (n int) {
		if err := d.QueryRow(`SELECT COUNT(*) FROM password_links`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	database.Close()

	// A server command opens the database without cleaning it.
	cmdDB, err := db.OpenForCommand(dbPath, "test", cfg)
	if err != nil {
		t.Fatal(err)
	}
	if n := links(cmdDB); n != 2 {
		t.Errorf("after a command: %d links, want 2", n)
	}
	cmdDB.Close()

	database, err = db.InitDB(dbPath, "test", cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	if n := links(database); n != 1 {
		t.Errorf("after startup: %d links, want 1 (the live one)", n)
	}
	if _, ok, err := db.FindPasswordLink(database, liveToken, time.Now()); err != nil || !ok {
		t.Errorf("the live link was lost (ok=%v, err=%v)", ok, err)
	}
	if _, ok, _ := db.FindPasswordLink(database, expiredToken, time.Now()); ok {
		t.Errorf("the expired link is still found")
	}
}

// Issue #45: the cookie is Secure when the request came over HTTPS, and a
// forwarded header is not believed from a client that is not a trusted proxy
// (#227; TestTrustedProxies_ForwardedProtoMakesTheCookieSecure covers one).
func TestSignIn_CookieIsSecureOverHTTPSOnly(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	body := `{"username":"alice","password":"` + goodPassword + `"}`

	for name, tc := range map[string]struct {
		target, forwarded string
		secure            bool
	}{
		"https":                      {"https://example.org/api/session", "", true},
		"plain http":                 {"http://example.org/api/session", "", false},
		"forwarded proto, untrusted": {"http://example.org/api/session", "https", false},
	} {
		req := httptest.NewRequest(http.MethodPost, tc.target, strings.NewReader(body))
		req.RemoteAddr = localClient
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		if tc.forwarded != "" {
			req.Header.Set("X-Forwarded-Proto", tc.forwarded)
		}
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("%s: sign in: %d (%s)", name, rec.Code, rec.Body.String())
		}
		if got := sessionCookie(t, rec).Secure; got != tc.secure {
			t.Errorf("%s: Secure = %v, want %v", name, got, tc.secure)
		}
	}
}

// Issue #390 slice 1: GET /api/session carries the account's language and
// region through as null when unset.
func TestSession_LanguageAndRegionAreNullWhenUnset(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)

	// Sign in
	cookie := signIn(t, e, "alice", goodPassword)

	// GET /api/session returns the account with language and region null
	rec := do(e, http.MethodGet, "/api/session", nil, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/session: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	var resp struct {
		Open    bool `json:"open"`
		Account struct {
			Username string  `json:"username"`
			Admin    bool    `json:"admin"`
			Language *string `json:"language"`
			Region   *string `json:"region"`
		} `json:"account"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("body is not JSON: %q", rec.Body.String())
	}
	if resp.Open || !resp.Account.Admin || resp.Account.Username != "alice" {
		t.Errorf("resp = %+v, want open=false, admin=true, username=alice", resp)
	}
	if resp.Account.Language != nil {
		t.Errorf("language = %v, want nil (Automatic)", resp.Account.Language)
	}
	if resp.Account.Region != nil {
		t.Errorf("region = %v, want nil (Automatic)", resp.Account.Region)
	}
}

// Issue #390 slice 1: GET /api/session carries the account's language and
// region through when they are set.
func TestSession_LanguageAndRegionAreReturnedWhenSet(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)

	// Set language and region
	if _, err := h.DB.Exec(`UPDATE accounts SET language = 'fr', region = 'FR' WHERE username = 'alice'`); err != nil {
		t.Fatalf("set language/region: %v", err)
	}

	// Sign in
	cookie := signIn(t, e, "alice", goodPassword)

	// GET /api/session returns the account with language and region set
	rec := do(e, http.MethodGet, "/api/session", nil, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/session: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	var resp struct {
		Open    bool `json:"open"`
		Account struct {
			Username string  `json:"username"`
			Admin    bool    `json:"admin"`
			Language *string `json:"language"`
			Region   *string `json:"region"`
		} `json:"account"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("body is not JSON: %q", rec.Body.String())
	}
	if resp.Open || !resp.Account.Admin || resp.Account.Username != "alice" {
		t.Errorf("resp = %+v, want open=false, admin=true, username=alice", resp)
	}
	if resp.Account.Language == nil || *resp.Account.Language != "fr" {
		t.Errorf("language = %v, want *\"fr\"", resp.Account.Language)
	}
	if resp.Account.Region == nil || *resp.Account.Region != "FR" {
		t.Errorf("region = %v, want *\"FR\"", resp.Account.Region)
	}
}

// Issue #390 slice 1: FindPasswordLink query includes language and region columns
func TestPasswordLink_QueryIncludesLocaleColumns(t *testing.T) {
	e, h, _ := newTestServer(t)
	token := newAccountWithLink(t, h, "regtest", time.Now())

	// The bug: FindPasswordLink query doesn't select language/region, causing scan error
	rec := do(e, http.MethodPost, "/api/set-password/lookup", map[string]string{"token": token})
	if rec.Code != http.StatusOK {
		t.Fatalf("lookup: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	if strings.TrimSpace(rec.Body.String()) != `{"username":"regtest"}` {
		t.Errorf("body = %s, want {\"username\":\"regtest\"}", rec.Body.String())
	}
}
