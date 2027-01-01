package tests

import (
	"database/sql"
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
)

// createdInvite is the answer of POST /api/invites.
type createdInvite struct {
	ID        int       `json:"id"`
	Token     string    `json:"token"`
	ExpiresAt time.Time `json:"expires_at"`
}

// inviteRow is one entry of GET /api/invites.
type inviteRow struct {
	ID        int       `json:"id"`
	CreatedBy *string   `json:"created_by"`
	CreatedAt time.Time `json:"created_at"`
	ExpiresAt time.Time `json:"expires_at"`
}

func newInvite(t *testing.T, e *echo.Echo, admin *http.Cookie) createdInvite {
	t.Helper()
	rec := do(e, http.MethodPost, "/api/invites", nil, admin)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/invites: got %d (%s), want 201", rec.Code, rec.Body.String())
	}
	var in createdInvite
	if err := json.Unmarshal(rec.Body.Bytes(), &in); err != nil {
		t.Fatalf("body is not an invite: %q", rec.Body.String())
	}
	return in
}

func pendingInvites(t *testing.T, e *echo.Echo, admin *http.Cookie) []inviteRow {
	t.Helper()
	rec := do(e, http.MethodGet, "/api/invites", nil, admin)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/invites: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	var rows []inviteRow
	if err := json.Unmarshal(rec.Body.Bytes(), &rows); err != nil {
		t.Fatalf("body is not a list of invites: %q", rec.Body.String())
	}
	return rows
}

var inviteAdminRoutes = []struct {
	method, path string
	body         any
}{
	{http.MethodGet, "/api/invites", nil},
	{http.MethodPost, "/api/invites", nil},
}

// Issue #226: the invite routes for admins answer 401 on an open instance and
// without a session, and 403 "admin only" to an account that is not an admin.
// (Cancelling is for owners too since #233: see TestDeleteInvite_*.)
func TestInviteRoutes_AdminOnly(t *testing.T) {
	e, h, _ := newTestServer(t)

	for _, r := range inviteAdminRoutes {
		t.Run("open instance "+r.method+" "+r.path, func(t *testing.T) {
			if rec := do(e, r.method, r.path, r.body); rec.Code != http.StatusUnauthorized {
				t.Errorf("got %d (%s), want 401", rec.Code, rec.Body.String())
			}
		})
	}

	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, false)
	member := signIn(t, e, "bob", goodPassword)

	for _, r := range inviteAdminRoutes {
		t.Run("no session "+r.method+" "+r.path, func(t *testing.T) {
			if rec := do(e, r.method, r.path, r.body); rec.Code != http.StatusUnauthorized {
				t.Errorf("got %d (%s), want 401", rec.Code, rec.Body.String())
			}
		})
		t.Run("not an admin "+r.method+" "+r.path, func(t *testing.T) {
			rec := do(e, r.method, r.path, r.body, member)
			if rec.Code != http.StatusForbidden || errorOf(t, rec) != "admin only" {
				t.Errorf("got %d %s, want 403 admin only", rec.Code, rec.Body.String())
			}
		})
	}

	var n int
	if err := h.DB.QueryRow(`SELECT COUNT(*) FROM invites`).Scan(&n); err != nil || n != 0 {
		t.Errorf("%d invites stored (err %v), want none", n, err)
	}
}

// Issue #226: POST /api/invites answers 201 with the id, a token of 32 random
// bytes and the end of its 7 days; only a hash of the token is stored.
func TestCreateInvite_TokenValidForSevenDaysStoredAsHash(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	seedAccount(t, h, "alice", goodPassword, true)
	admin := signIn(t, e, "alice", goodPassword)

	first := newInvite(t, e, admin)
	second := newInvite(t, e, admin)

	if first.ID == 0 || first.ID == second.ID {
		t.Errorf("ids %d and %d should be set and differ", first.ID, second.ID)
	}
	if first.Token == second.Token {
		t.Errorf("two invites share a token")
	}
	if want := h.Now().Add(7 * 24 * time.Hour); !first.ExpiresAt.Equal(want.Truncate(time.Second)) {
		t.Errorf("expires_at = %s, want %s", first.ExpiresAt, want)
	}
	if got := accounts.HashToken(first.Token); got == "" {
		t.Errorf("token %q is not 32 bytes of base64url", first.Token)
	}
	var stored string
	if err := h.DB.QueryRow(`SELECT token_hash FROM invites WHERE id = ?`, first.ID).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if stored != accounts.HashToken(first.Token) || stored == first.Token {
		t.Errorf("stored %q, want the hash of the token", stored)
	}
}

// Issue #226: GET /api/invites lists the pending invites for every admin, with
// who created them (a username, or null once that account is removed).
func TestListInvites_PendingOnesWithTheirCreator(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "carol", goodPassword, true)
	alice := signIn(t, e, "alice", goodPassword)
	carol := signIn(t, e, "carol", goodPassword)

	fromAlice := newInvite(t, e, alice)
	fromCarol := newInvite(t, e, carol)

	for _, viewer := range []*http.Cookie{alice, carol} {
		rows := pendingInvites(t, e, viewer)
		if len(rows) != 2 {
			t.Fatalf("got %d invites, want 2: %+v", len(rows), rows)
		}
		for i, want := range []struct {
			id        int
			createdBy string
		}{{fromAlice.ID, "alice"}, {fromCarol.ID, "carol"}} {
			got := rows[i]
			if got.ID != want.id || got.CreatedBy == nil || *got.CreatedBy != want.createdBy {
				t.Errorf("row %d = %+v, want id %d by %s", i, got, want.id, want.createdBy)
			}
			if got.CreatedAt.IsZero() || !got.ExpiresAt.Equal(got.CreatedAt.Add(7*24*time.Hour)) {
				t.Errorf("row %d: created %s, expires %s, want 7 days apart", i, got.CreatedAt, got.ExpiresAt)
			}
		}
	}
}

// Issue #226: an invite whose creator is removed stays valid and is listed
// with a null creator; one that expired or was used is not listed.
func TestListInvites_OnlyPendingAndAnOrphanHasNoCreator(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "carol", goodPassword, true)
	alice := signIn(t, e, "alice", goodPassword)
	carol := signIn(t, e, "carol", goodPassword)

	orphan := newInvite(t, e, carol)
	expired := newInvite(t, e, alice)
	used := newInvite(t, e, alice)
	live := newInvite(t, e, alice)
	if _, err := h.DB.Exec(`UPDATE invites SET expires_at = ? WHERE id = ?`, h.Now().Add(-time.Second).UTC(), expired.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := h.DB.Exec(`DELETE FROM invites WHERE id = ?`, used.ID); err != nil {
		t.Fatal(err)
	}
	if rec := do(e, http.MethodDelete, "/api/accounts/carol", nil, alice); rec.Code != http.StatusNoContent {
		t.Fatalf("remove carol: %d (%s)", rec.Code, rec.Body.String())
	}

	rows := pendingInvites(t, e, alice)
	if len(rows) != 2 || rows[0].ID != orphan.ID || rows[1].ID != live.ID {
		t.Fatalf("got %+v, want the orphan and the live invite", rows)
	}
	if rows[0].CreatedBy != nil {
		t.Errorf("orphan created_by = %q, want null", *rows[0].CreatedBy)
	}
	if rows[1].CreatedBy == nil || *rows[1].CreatedBy != "alice" {
		t.Errorf("live created_by = %v, want alice", rows[1].CreatedBy)
	}
}

// Issue #226: any admin can cancel a pending invite, which then stops
// working; an unknown, cancelled or expired one is a 404.
func TestDeleteInvite_AnyAdminCancelsAPendingInvite(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "carol", goodPassword, true)
	alice := signIn(t, e, "alice", goodPassword)
	carol := signIn(t, e, "carol", goodPassword)
	cancelled := newInvite(t, e, alice)
	kept := newInvite(t, e, alice)
	expired := newInvite(t, e, alice)
	if _, err := h.DB.Exec(`UPDATE invites SET expires_at = ? WHERE id = ?`, h.Now().Add(-time.Second).UTC(), expired.ID); err != nil {
		t.Fatal(err)
	}

	tests := []struct {
		name string
		path string
		code int
	}{
		{"another admin cancels it", "/api/invites/" + itoa(cancelled.ID), http.StatusNoContent},
		{"cancelled already", "/api/invites/" + itoa(cancelled.ID), http.StatusNotFound},
		{"expired", "/api/invites/" + itoa(expired.ID), http.StatusNotFound},
		{"unknown", "/api/invites/9999", http.StatusNotFound},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if rec := do(e, http.MethodDelete, tt.path, nil, carol); rec.Code != tt.code {
				t.Errorf("got %d (%s), want %d", rec.Code, rec.Body.String(), tt.code)
			}
		})
	}
	if rows := pendingInvites(t, e, alice); len(rows) != 1 || rows[0].ID != kept.ID {
		t.Errorf("pending after the cancel = %+v, want only invite %d", rows, kept.ID)
	}
}

const (
	inviteLookupRoute = "/api/invite/lookup"
	inviteRoute       = "/api/invite"
	inviteExpired     = "This invite has expired or was already used. Ask the person who sent it for a new one."
)

// Issue #226: a lookup says 200 {} for a valid invite without using it up,
// with no session, and 404 for one that is expired, used, cancelled or no
// token at all.
func TestLookupInvite_ValidIsPublicAndNotUsedUp(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	seedAccount(t, h, "alice", goodPassword, true)
	admin := signIn(t, e, "alice", goodPassword)
	valid := newInvite(t, e, admin)
	expired := newInvite(t, e, admin)
	cancelled := newInvite(t, e, admin)
	if _, err := h.DB.Exec(`UPDATE invites SET expires_at = ? WHERE id = ?`, h.Now().Add(-time.Second).UTC(), expired.ID); err != nil {
		t.Fatal(err)
	}
	if rec := do(e, http.MethodDelete, "/api/invites/"+itoa(cancelled.ID), nil, admin); rec.Code != http.StatusNoContent {
		t.Fatal(rec.Code)
	}

	for i := 0; i < 2; i++ { // twice: the first lookup does not use it up
		rec := do(e, http.MethodPost, inviteLookupRoute, map[string]string{"token": valid.Token})
		if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != "{}" {
			t.Errorf("lookup %d: got %d %q, want 200 {}", i+1, rec.Code, rec.Body.String())
		}
	}
	for name, token := range map[string]string{
		"expired":     expired.Token,
		"cancelled":   cancelled.Token,
		"not a token": "nope",
		"unknown":     strings.Repeat("A", 43),
	} {
		t.Run(name, func(t *testing.T) {
			rec := do(e, http.MethodPost, inviteLookupRoute, map[string]string{"token": token})
			if rec.Code != http.StatusNotFound || errorOf(t, rec) != inviteExpired {
				t.Errorf("got %d %s, want 404 %q", rec.Code, rec.Body.String(), inviteExpired)
			}
		})
	}
}

// Issue #226: a lookup with a token that is not valid counts on the link
// counter of the client IP, shared with the set-password links and apart from
// sign-in; while the IP waits, even a valid invite is refused with 429.
func TestLookupInvite_InvalidTokensMakeTheIPWait(t *testing.T) {
	const ip = "203.0.113.7:4000"
	e, h, _ := newTestServer(t)
	freezeClock(h)
	h.AllowInsecureSignIn = true
	seedAccount(t, h, "alice", goodPassword, true)
	admin := signIn(t, e, "alice", goodPassword)
	valid := newInvite(t, e, admin)
	invalid := strings.Repeat("A", 43)

	for i := 1; i <= 5; i++ { // the first failures cost nothing
		rec := post(e, http.MethodPost, inviteLookupRoute, ip, `{"token":"`+invalid+`"}`)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("invalid token %d: got %d (%s), want 404", i, rec.Code, rec.Body.String())
		}
	}
	expectWaiting(t, post(e, http.MethodPost, inviteLookupRoute, ip, `{"token":"`+valid.Token+`"}`), "60")
	// The set-password links share the counter; sign-in has its own.
	expectWaiting(t, post(e, http.MethodPost, lookupRoute, ip, `{"token":"`+invalid+`"}`), "60")
	if rec := attempt(e, ip, "alice", goodPassword); rec.Code != http.StatusNoContent {
		t.Errorf("sign-in from the IP that waits on links: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}

func useInvite(e *echo.Echo, token, username, password string, cookies ...*http.Cookie) *httptest.ResponseRecorder {
	return do(e, http.MethodPost, inviteRoute, map[string]string{"token": token, "username": username, "password": password}, cookies...)
}

func codeOf(t *testing.T, rec *httptest.ResponseRecorder) string {
	t.Helper()
	var b struct {
		Code string `json:"code"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &b); err != nil {
		t.Fatalf("body is not an error object: %q", rec.Body.String())
	}
	return b.Code
}

// inviteInstance is an instance with an admin, alice, and one pending invite.
func inviteInstance(t *testing.T) (*echo.Echo, *handlers.Handler, createdInvite) {
	t.Helper()
	e, h, _ := newTestServer(t)
	freezeClock(h)
	seedAccount(t, h, "alice", goodPassword, true)
	return e, h, newInvite(t, e, signIn(t, e, "alice", goodPassword))
}

func accountCount(t *testing.T, h *handlers.Handler) (n int) {
	t.Helper()
	if err := h.DB.QueryRow(`SELECT COUNT(*) FROM accounts`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// Issue #226: using an invite creates the account (not an admin, with the
// chosen password), signs this browser in, and uses the invite up.
func TestUseInvite_CreatesAMemberAndSignsIn(t *testing.T) {
	e, h, inv := inviteInstance(t)

	rec := useInvite(e, inv.Token, "Dana", "a long enough password")
	if rec.Code != http.StatusNoContent {
		t.Fatalf("got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	cookie := sessionCookie(t, rec)
	if !cookie.HttpOnly || cookie.SameSite != http.SameSiteStrictMode || cookie.MaxAge <= 0 {
		t.Errorf("cookie = %+v, want HttpOnly, SameSite=Strict and a Max-Age", cookie)
	}

	session := do(e, http.MethodGet, "/api/session", nil, cookie)
	var got struct {
		Account struct {
			Username string `json:"username"`
			Admin    bool   `json:"admin"`
		} `json:"account"`
	}
	if err := json.Unmarshal(session.Body.Bytes(), &got); err != nil || got.Account.Username != "dana" || got.Account.Admin {
		t.Errorf("session = %d %s, want dana, not an admin", session.Code, session.Body.String())
	}
	signIn(t, e, "dana", "a long enough password") // the password was stored

	var seen sql.NullTime
	if err := h.DB.QueryRow(`SELECT last_seen_at FROM accounts WHERE username = 'dana'`).Scan(&seen); err != nil || !seen.Valid {
		t.Errorf("last_seen_at = %v (err %v), want set by the sign-in", seen, err)
	}
	if rec := useInvite(e, inv.Token, "erin", "a long enough password"); rec.Code != http.StatusNotFound {
		t.Errorf("second use: got %d (%s), want 404", rec.Code, rec.Body.String())
	}
	if n := accountCount(t, h); n != 2 {
		t.Errorf("%d accounts, want 2", n)
	}
}

// Issue #226: a session this browser already had ends when it uses an invite;
// other accounts' sessions stay.
func TestUseInvite_EndsTheSessionTheBrowserHad(t *testing.T) {
	e, _, inv := inviteInstance(t)
	alice := signIn(t, e, "alice", goodPassword)
	aliceElsewhere := signIn(t, e, "alice", goodPassword)

	rec := useInvite(e, inv.Token, "dana", "a long enough password", alice)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	if got := do(e, http.MethodGet, "/api/session", nil, alice); got.Code != http.StatusUnauthorized {
		t.Errorf("the old session: got %d, want 401", got.Code)
	}
	if got := do(e, http.MethodGet, "/api/session", nil, aliceElsewhere); got.Code != http.StatusOK {
		t.Errorf("alice's other session: got %d, want 200", got.Code)
	}
	if got := do(e, http.MethodGet, "/api/session", nil, sessionCookie(t, rec)); got.Code != http.StatusOK {
		t.Errorf("the new session: got %d, want 200", got.Code)
	}
}

// Issue #226: a username that breaks a rule, a username that is taken (code
// username_taken) and a refused password leave the invite valid.
func TestUseInvite_RefusalsLeaveTheInviteValid(t *testing.T) {
	tests := []struct {
		name, username, password string
		wantError, wantCode      string
	}{
		{"username taken", "alice", "a long enough password", "This username is taken.", "username_taken"},
		{"username taken in another case", "ALICE", "a long enough password", "This username is taken.", "username_taken"},
		{"username breaks a rule", "a b", "a long enough password", accounts.ErrInvalidUsername.Error(), "username_invalid"},
		{"password too short", "dana", "short", accounts.ErrPasswordTooShort.Error(), "password_too_short"},
		{"password is the username", "dana.dana.dana", "dana.dana.dana", accounts.ErrPasswordIsUsername.Error(), "password_is_username"},
		{"password too common", "dana", "password1234", accounts.ErrPasswordTooCommon.Error(), "password_too_common"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			e, h, inv := inviteInstance(t)

			rec := useInvite(e, inv.Token, tt.username, tt.password)
			if rec.Code != http.StatusBadRequest || errorOf(t, rec) != tt.wantError || codeOf(t, rec) != tt.wantCode {
				t.Errorf("got %d %s, want 400 %q with code %q", rec.Code, rec.Body.String(), tt.wantError, tt.wantCode)
			}
			if len(rec.Result().Cookies()) != 0 {
				t.Errorf("a cookie was set")
			}
			if n := accountCount(t, h); n != 1 {
				t.Errorf("%d accounts, want 1", n)
			}
			if ok := do(e, http.MethodPost, inviteLookupRoute, map[string]string{"token": inv.Token}); ok.Code != http.StatusOK {
				t.Errorf("the invite after the refusal: got %d, want 200", ok.Code)
			}
			if rec := useInvite(e, inv.Token, "dana", "a long enough password"); rec.Code != http.StatusNoContent {
				t.Errorf("a good use afterwards: got %d (%s), want 204", rec.Code, rec.Body.String())
			}
		})
	}
}

// Issue #226: an invite that is expired, used, cancelled or no token is a 404
// before any username or password check, and creates no account.
func TestUseInvite_InvalidInviteIs404BeforeAnyCheck(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	seedAccount(t, h, "alice", goodPassword, true)
	admin := signIn(t, e, "alice", goodPassword)
	expired := newInvite(t, e, admin)
	cancelled := newInvite(t, e, admin)
	if _, err := h.DB.Exec(`UPDATE invites SET expires_at = ? WHERE id = ?`, h.Now().Add(-time.Second).UTC(), expired.ID); err != nil {
		t.Fatal(err)
	}
	if rec := do(e, http.MethodDelete, "/api/invites/"+itoa(cancelled.ID), nil, admin); rec.Code != http.StatusNoContent {
		t.Fatal(rec.Code)
	}

	for name, token := range map[string]string{
		"expired": expired.Token, "cancelled": cancelled.Token,
		"not a token": "nope", "unknown": strings.Repeat("A", 43),
	} {
		t.Run(name, func(t *testing.T) {
			// A taken username and a short password: the invite is judged first.
			rec := useInvite(e, token, "alice", "short")
			if rec.Code != http.StatusNotFound || errorOf(t, rec) != inviteExpired {
				t.Errorf("got %d %s, want 404 %q", rec.Code, rec.Body.String(), inviteExpired)
			}
		})
	}
	if n := accountCount(t, h); n != 1 {
		t.Errorf("%d accounts, want 1", n)
	}
}

// Issue #226: an invalid token sent to the use route counts on the link
// counter; while the IP waits, a valid invite is refused with 429.
func TestUseInvite_InvalidTokensMakeTheIPWait(t *testing.T) {
	const ip = "203.0.113.7:4000"
	e, h, inv := inviteInstance(t)
	h.AllowInsecureSignIn = true
	invalid := strings.Repeat("A", 43)
	body := func(token string) string {
		return `{"token":"` + token + `","username":"dana","password":"a long enough password"}`
	}

	for i := 1; i <= 5; i++ {
		if rec := post(e, http.MethodPost, inviteRoute, ip, body(invalid)); rec.Code != http.StatusNotFound {
			t.Fatalf("invalid token %d: got %d (%s), want 404", i, rec.Code, rec.Body.String())
		}
	}
	expectWaiting(t, post(e, http.MethodPost, inviteRoute, ip, body(inv.Token)), "60")
	if n := accountCount(t, h); n != 1 {
		t.Errorf("%d accounts, want 1", n)
	}
}

// Issue #226: a password over plain HTTP from a public address is refused
// with 403 and leaves the invite valid, unless auth.allow_insecure_sign_in.
func TestUseInvite_PlainHTTPFromAPublicAddress(t *testing.T) {
	const public = "203.0.113.7:4000"
	e, h, inv := inviteInstance(t)
	body := `{"token":"` + inv.Token + `","username":"dana","password":"a long enough password"}`

	rec := post(e, http.MethodPost, inviteRoute, public, body)
	if rec.Code != http.StatusForbidden || errorOf(t, rec) != plainHTTP {
		t.Fatalf("got %d (%s), want 403 %q", rec.Code, rec.Body.String(), plainHTTP)
	}
	if n := accountCount(t, h); n != 1 {
		t.Errorf("%d accounts, want 1", n)
	}
	h.AllowInsecureSignIn = true
	if rec := post(e, http.MethodPost, inviteRoute, public, body); rec.Code != http.StatusNoContent {
		t.Errorf("with the setting: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}

// Issue #226: the account's removal leaves the invites it created valid.
func TestUseInvite_StillValidAfterItsCreatorIsRemoved(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "carol", goodPassword, true)
	alice := signIn(t, e, "alice", goodPassword)
	inv := newInvite(t, e, signIn(t, e, "carol", goodPassword))
	if rec := do(e, http.MethodDelete, "/api/accounts/carol", nil, alice); rec.Code != http.StatusNoContent {
		t.Fatal(rec.Code)
	}

	if rec := useInvite(e, inv.Token, "dana", "a long enough password"); rec.Code != http.StatusNoContent {
		t.Errorf("got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}

// Issue #226: two uses of the same token at the same moment, with different
// usernames, create exactly one account; the other gets a 404.
func TestUseInvite_RaceCreatesOneAccount(t *testing.T) {
	e, h, inv := inviteInstance(t)
	const racers = 4

	codes := make(chan int, racers)
	start := make(chan struct{})
	for i := 0; i < racers; i++ {
		go func() {
			<-start
			codes <- useInvite(e, inv.Token, "racer"+itoa(i), "a long enough password").Code
		}()
	}
	close(start)
	got := map[int]int{}
	for i := 0; i < racers; i++ {
		got[<-codes]++
	}

	if got[http.StatusNoContent] != 1 || got[http.StatusNotFound] != racers-1 {
		t.Errorf("answers = %v, want one 204 and %d 404", got, racers-1)
	}
	if n := accountCount(t, h); n != 2 {
		t.Errorf("%d accounts, want 2 (alice and one racer)", n)
	}
}

// Issue #226: expired invites are deleted at startup with the sessions and
// the set-password links, and only then; a pending one stays.
func TestInitDB_DeletesExpiredInvitesAtStartup(t *testing.T) {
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
	// One invite ended a minute ago, one has a minute to go.
	_, expiredToken, _, err := db.CreateInvite(database, acc.ID, time.Now().Add(-db.InviteValidity-time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	_, liveToken, _, err := db.CreateInvite(database, acc.ID, time.Now().Add(-db.InviteValidity+time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	invites := func(d *sql.DB) (n int) {
		if err := d.QueryRow(`SELECT COUNT(*) FROM invites`).Scan(&n); err != nil {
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
	if n := invites(cmdDB); n != 2 {
		t.Errorf("after a command: %d invites, want 2", n)
	}
	cmdDB.Close()

	database, err = db.InitDB(dbPath, "test", cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	if n := invites(database); n != 1 {
		t.Errorf("after startup: %d invites, want 1 (the pending one)", n)
	}
	if _, ok, err := db.FindInvite(database, liveToken, time.Now()); err != nil || !ok {
		t.Errorf("the pending invite was lost (ok=%v, err=%v)", ok, err)
	}
	var left int
	if err := database.QueryRow(`SELECT COUNT(*) FROM invites WHERE token_hash = ?`, accounts.HashToken(expiredToken)).Scan(&left); err != nil || left != 0 {
		t.Errorf("the expired invite is still stored (%d, err %v)", left, err)
	}
}
