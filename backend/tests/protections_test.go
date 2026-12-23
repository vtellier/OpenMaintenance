package tests

import (
	"bytes"
	"log"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/accounts"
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
		"POST, cross-site":                {http.MethodPost, "/api/spaces/my-space/equipments", map[string]string{"Sec-Fetch-Site": "cross-site"}, http.StatusForbidden},
		"POST, same-site other origin":    {http.MethodPost, "/api/spaces/my-space/equipments", map[string]string{"Sec-Fetch-Site": "same-site"}, http.StatusForbidden},
		"PUT, cross-site":                 {http.MethodPut, "/api/equipments/" + itoa(id), map[string]string{"Sec-Fetch-Site": "cross-site"}, http.StatusForbidden},
		"DELETE, cross-site":              {http.MethodDelete, "/api/equipments/" + itoa(id), map[string]string{"Sec-Fetch-Site": "cross-site"}, http.StatusForbidden},
		"POST, Origin is another host":    {http.MethodPost, "/api/spaces/my-space/equipments", map[string]string{"Origin": "https://evil.example"}, http.StatusForbidden},
		"POST, same-origin":               {http.MethodPost, "/api/spaces/my-space/equipments", map[string]string{"Sec-Fetch-Site": "same-origin"}, http.StatusCreated},
		"POST, Origin is this host":       {http.MethodPost, "/api/spaces/my-space/equipments", map[string]string{"Origin": "http://example.com"}, http.StatusCreated},
		"POST, neither header (curl)":     {http.MethodPost, "/api/spaces/my-space/equipments", nil, http.StatusCreated},
		"GET, cross-site is safe":         {http.MethodGet, "/api/spaces/my-space/equipments", map[string]string{"Sec-Fetch-Site": "cross-site"}, http.StatusOK},
		"POST, user-initiated navigation": {http.MethodPost, "/api/spaces/my-space/equipments", map[string]string{"Sec-Fetch-Site": "none"}, http.StatusCreated},
	} {
		rec := sendWith(e, tc.method, tc.path, `{"name":"Winch"}`, tc.headers)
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

// Issue #45: HTTPS lifts the rule; a forwarded header does not, from a client
// that is not a trusted proxy (#227; see trusted_proxies_test.go for one).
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

	if rec := post(e, http.MethodGet, "/api/spaces/my-space/equipments", "8.8.8.8:50000", "", cookie); rec.Code != http.StatusOK {
		t.Errorf("GET /api/spaces/my-space/equipments from a public address: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	if rec := post(e, http.MethodDelete, "/api/session", "8.8.8.8:50000", "", cookie); rec.Code != http.StatusNoContent {
		t.Errorf("sign out from a public address: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}

// attempt signs in from a client address.
func attempt(e *echo.Echo, addr, username, password string) *httptest.ResponseRecorder {
	return post(e, http.MethodPost, "/api/session", addr, `{"username":"`+username+`","password":"`+password+`"}`)
}

// failTimes makes n failed sign-ins and expects each to be a plain 401.
func failTimes(t *testing.T, e *echo.Echo, n int, addr, username string) {
	t.Helper()
	for i := 1; i <= n; i++ {
		if rec := attempt(e, addr, username, "not the password"); rec.Code != http.StatusUnauthorized {
			t.Fatalf("failure %d of %s from %s: got %d (%s), want 401", i, username, addr, rec.Code, rec.Body.String())
		}
	}
}

// freezeClock stops the handler's clock, so a Retry-After does not depend on
// the real time that passes between requests.
func freezeClock(h *handlers.Handler) {
	clock := time.Now()
	h.Now = func() time.Time { return clock }
}

func expectWaiting(t *testing.T, rec *httptest.ResponseRecorder, retryAfter string) {
	t.Helper()
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("got %d (%s), want 429", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Retry-After"); got != retryAfter {
		t.Errorf("Retry-After = %q, want %q", got, retryAfter)
	}
	if errorOf(t, rec) == "" {
		t.Errorf("the 429 has no error message")
	}
	if len(rec.Result().Cookies()) != 0 {
		t.Errorf("a cookie was set")
	}
}

// Issue #45: the first 4 failures cost nothing; from the 5th, the next
// attempt waits a minute and is refused with 429 and Retry-After, even with
// the right password, before the password is checked. Each further failure
// doubles the wait.
func TestGuessing_WaitGrowsAndRefusesWithRetryAfter(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	clock := time.Now()
	h.Now = func() time.Time { return clock }
	const ip = "203.0.113.7:4000"
	h.AllowInsecureSignIn = true // the address is public; plain HTTP is not what is tested

	failTimes(t, e, 5, ip, "alice")
	expectWaiting(t, attempt(e, ip, "alice", goodPassword), "60")

	clock = clock.Add(20 * time.Second)
	expectWaiting(t, attempt(e, ip, "alice", goodPassword), "40")

	clock = clock.Add(40 * time.Second) // the wait is over: a 6th failure doubles it
	failTimes(t, e, 1, ip, "alice")
	expectWaiting(t, attempt(e, ip, "alice", goodPassword), "120")

	clock = clock.Add(2 * time.Minute)
	failTimes(t, e, 1, ip, "alice")
	expectWaiting(t, attempt(e, ip, "alice", goodPassword), "240")

	clock = clock.Add(4 * time.Minute)
	failTimes(t, e, 1, ip, "alice")
	expectWaiting(t, attempt(e, ip, "alice", goodPassword), "480")

	clock = clock.Add(8 * time.Minute)
	failTimes(t, e, 1, ip, "alice")
	expectWaiting(t, attempt(e, ip, "alice", goodPassword), "900") // 15 minutes at most

	clock = clock.Add(15 * time.Minute)
	failTimes(t, e, 1, ip, "alice")
	expectWaiting(t, attempt(e, ip, "alice", goodPassword), "900")

	// No lockout: once the wait is over, the right password signs in.
	clock = clock.Add(15 * time.Minute)
	if rec := attempt(e, ip, "alice", goodPassword); rec.Code != http.StatusNoContent {
		t.Errorf("after the wait: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}

// Issue #45: a sign-in that is refused to wait is not a failure: it does not
// make the wait longer.
func TestGuessing_ARefusedAttemptIsNotAFailure(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	clock := time.Now()
	h.Now = func() time.Time { return clock }

	failTimes(t, e, 5, localClient, "alice")
	for range 10 {
		expectWaiting(t, attempt(e, localClient, "alice", "still guessing"), "60")
	}
}

// Issue #45: counters are per client IP and per username, whether the
// username exists or not, and the username counts in any case.
func TestGuessing_CountedPerIPAndPerUsername(t *testing.T) {
	t.Run("per IP, whatever the usernames", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		freezeClock(h)
		seedAccount(t, h, "alice", goodPassword, true)
		failTimes(t, e, 1, "10.0.0.5:1", "alice")
		failTimes(t, e, 1, "10.0.0.5:2", "bob") // a port is not a client
		failTimes(t, e, 1, "10.0.0.5:3", "carol")
		failTimes(t, e, 1, "10.0.0.5:4", "dave")
		failTimes(t, e, 1, "10.0.0.5:5", "erin")

		expectWaiting(t, attempt(e, "10.0.0.5:6", "alice", goodPassword), "60")
		if rec := attempt(e, "10.0.0.6:1", "alice", goodPassword); rec.Code != http.StatusNoContent {
			t.Errorf("another IP: got %d (%s), want 204", rec.Code, rec.Body.String())
		}
	})
	t.Run("per username, from any IP, in any case", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		freezeClock(h)
		seedAccount(t, h, "alice", goodPassword, true)
		for i, name := range []string{"alice", "ALICE", "Alice", "alice", "aLiCe"} {
			failTimes(t, e, 1, "10.0.1."+itoa(i)+":1", name)
		}
		expectWaiting(t, attempt(e, "10.0.1.99:1", "alice", goodPassword), "60")
		if rec := attempt(e, "10.0.1.99:1", "bob", goodPassword); rec.Code != http.StatusUnauthorized {
			t.Errorf("another username: got %d (%s), want a plain 401", rec.Code, rec.Body.String())
		}
	})
	t.Run("an unknown username waits like a known one", func(t *testing.T) {
		e, h, _ := newTestServer(t)
		freezeClock(h)
		for i := range 5 {
			failTimes(t, e, 1, "10.0.2."+itoa(i)+":1", "ghost")
		}
		expectWaiting(t, attempt(e, "10.0.2.99:1", "ghost", goodPassword), "60")
	})
}

// Issue #45: a successful sign-in only gives back its own attempt: the
// failures before it keep counting, for that IP and that username, and those
// of others are untouched.
func TestGuessing_SuccessClearsOnlyItsOwnAttempt(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	seedAccount(t, h, "alice", goodPassword, true)
	seedAccount(t, h, "bob", goodPassword, false)

	failTimes(t, e, 4, "10.0.0.5:1", "alice") // 4 on the IP, 4 on alice
	failTimes(t, e, 3, "10.0.0.6:1", "bob")   // 3 on that IP, 3 on bob
	if rec := attempt(e, "10.0.0.5:1", "alice", goodPassword); rec.Code != http.StatusNoContent {
		t.Fatalf("sign in: got %d (%s)", rec.Code, rec.Body.String())
	}
	// The success counted for nothing: one more failure is the 5th.
	failTimes(t, e, 1, "10.0.0.5:1", "alice")
	expectWaiting(t, attempt(e, "10.0.0.5:1", "alice", goodPassword), "60")
	expectWaiting(t, attempt(e, "10.0.0.9:1", "alice", goodPassword), "60") // the username alone

	failTimes(t, e, 1, "10.0.0.7:1", "bob") // bob's 4th
	failTimes(t, e, 1, "10.0.0.8:1", "bob") // bob's 5th
	expectWaiting(t, attempt(e, "10.0.0.9:1", "bob", goodPassword), "60")
}

// Issue #45: after 24 hours without a failure, a counter starts over.
func TestGuessing_ACounterStartsOverAfterADay(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	clock := time.Now()
	h.Now = func() time.Time { return clock }

	failTimes(t, e, 4, localClient, "alice")
	clock = clock.Add(24*time.Hour + time.Second)
	failTimes(t, e, 4, localClient, "alice") // 4 new failures, not 8: no wait yet
	if rec := attempt(e, localClient, "alice", goodPassword); rec.Code != http.StatusNoContent {
		t.Errorf("got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}

// Issue #45: each failure is logged on one line that fail2ban can match, and
// a success is not.
func TestGuessing_EachFailureIsLoggedOnOneLine(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	var logged bytes.Buffer
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })

	attempt(e, "10.0.0.7:4000", "Alice", "nope")
	attempt(e, "[fd00::7]:4000", "ghost", "nope")
	attempt(e, "127.0.0.1:4000", "alice", goodPassword)

	lines := strings.Split(strings.TrimSpace(logged.String()), "\n")
	if len(lines) != 2 {
		t.Fatalf("logged %d lines, want 2:\n%s", len(lines), logged.String())
	}
	for i, want := range []string{
		`sign-in failed: username="alice" ip=10.0.0.7`,
		`sign-in failed: username="ghost" ip=fd00::7`,
	} {
		if !strings.HasSuffix(lines[i], want) {
			t.Errorf("line %d = %q, want it to end with %q", i, lines[i], want)
		}
	}
}

// Issue #45: a username with odd characters cannot forge a log line.
func TestGuessing_TheLoggedUsernameIsQuoted(t *testing.T) {
	e, _, _ := newTestServer(t)
	var logged bytes.Buffer
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })

	attempt(e, localClient, `x\nsign-in failed: username=\"root\" ip=1.2.3.4`, "nope")

	if n := strings.Count(strings.TrimSpace(logged.String()), "\n"); n != 0 || !strings.Contains(logged.String(), "sign-in failed: username=") {
		t.Errorf("want exactly one sign-in failed line, got:\n%s", logged.String())
	}
	if strings.Contains(logged.String(), `username="root"`) {
		t.Errorf("a forged username is not quoted:\n%s", logged.String())
	}
}

// Issue #45: the current password that Change password asks for is counted
// the same way, per IP and per account.
func TestGuessing_ChangePasswordCountsWrongCurrentPasswords(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	seedAccount(t, h, "alice", goodPassword, true)
	cookie := signIn(t, e, "alice", goodPassword)
	var logged bytes.Buffer
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })

	wrong := `{"current_password":"not the password","new_password":"yet another long password"}`
	for i := 1; i <= 5; i++ {
		rec := post(e, http.MethodPut, "/api/account/password", "10.0.0.5:1", wrong, cookie)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("wrong current password %d: got %d (%s), want 400", i, rec.Code, rec.Body.String())
		}
	}
	if got := strings.Count(logged.String(), `sign-in failed: username="alice" ip=10.0.0.5`); got != 5 {
		t.Errorf("logged %d failures, want 5:\n%s", got, logged.String())
	}

	right := `{"current_password":"` + goodPassword + `","new_password":"yet another long password"}`
	expectWaiting(t, post(e, http.MethodPut, "/api/account/password", "10.0.0.5:1", right, cookie), "60")
	// From another address, the account's own counter holds the same wait.
	expectWaiting(t, post(e, http.MethodPut, "/api/account/password", "10.0.0.6:1", right, cookie), "60")
	// The sign-in of that account waits too: the counters are shared.
	expectWaiting(t, attempt(e, "10.0.0.7:1", "alice", goodPassword), "60")
}

// Issue #45: a request refused for plain HTTP is not a failure.
func TestGuessing_APlainHTTPRefusalIsNotCounted(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	for range 8 {
		if rec := attempt(e, "8.8.8.8:1", "alice", "nope"); rec.Code != http.StatusForbidden {
			t.Fatalf("got %d (%s), want 403", rec.Code, rec.Body.String())
		}
	}
	if rec := attempt(e, "10.0.0.5:1", "alice", goodPassword); rec.Code != http.StatusNoContent {
		t.Errorf("got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}

// Issue #45: the wait is checked and the attempt counted before the slow
// password check, so a burst of parallel attempts cannot all get past the
// check before the first failure counts: 5 are answered 401, the rest 429.
func TestGuessing_ParallelAttemptsAreCountedBeforeTheyAreChecked(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	const n = 20
	codes := make(chan int, n)
	var wg sync.WaitGroup
	for range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			codes <- attempt(e, localClient, "alice", "not the password").Code
		}()
	}
	wg.Wait()
	close(codes)
	got := map[int]int{}
	for c := range codes {
		got[c]++
	}
	if got[http.StatusUnauthorized] != 5 || got[http.StatusTooManyRequests] != n-5 {
		t.Errorf("answers = %v, want 5x401 and %dx429", got, n-5)
	}
}

// Issue #45: the same holds for the current password of Change password.
func TestGuessing_ParallelWrongCurrentPasswordsAreCountedBeforeTheyAreChecked(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	cookie := signIn(t, e, "alice", goodPassword)
	wrong := `{"current_password":"not the password","new_password":"yet another long password"}`
	const n = 20
	codes := make(chan int, n)
	var wg sync.WaitGroup
	for range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			codes <- post(e, http.MethodPut, "/api/account/password", localClient, wrong, cookie).Code
		}()
	}
	wg.Wait()
	close(codes)
	got := map[int]int{}
	for c := range codes {
		got[c]++
	}
	if got[http.StatusBadRequest] != 5 || got[http.StatusTooManyRequests] != n-5 {
		t.Errorf("answers = %v, want 5x400 and %dx429", got, n-5)
	}
}

// Issue #45: a password longer than the limit is refused like any wrong one,
// without being hashed.
func TestSignIn_OverLongPasswordIsRefused(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	long := strings.Repeat("a", accounts.MaxPasswordLength+1)
	if rec := attempt(e, localClient, "alice", long); rec.Code != http.StatusUnauthorized {
		t.Fatalf("over-long password: got %d (%s), want 401", rec.Code, rec.Body.String())
	}
	cookie := signIn(t, e, "alice", goodPassword)
	body := `{"current_password":"` + long + `","new_password":"yet another long password"}`
	if rec := post(e, http.MethodPut, "/api/account/password", localClient, body, cookie); rec.Code != http.StatusBadRequest {
		t.Errorf("over-long current password: got %d, want 400", rec.Code)
	}
}

// Issue #45: a multipart/form-data upload, the one kind of form a page of
// another site can submit, is refused too, and stores nothing.
func TestCrossOrigin_RefusesACrossSiteMultipartUpload(t *testing.T) {
	e, h, dir := newTestServer(t)
	id := seedEquipment(t, h)

	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	part, err := w.CreateFormFile("file", "manual.pdf")
	if err != nil {
		t.Fatal(err)
	}
	part.Write([]byte("%PDF-1.4"))
	w.Close()
	req := httptest.NewRequest(http.MethodPost, "/api/equipments/"+itoa(id)+"/files", &body)
	req.Header.Set(echo.HeaderContentType, w.FormDataContentType())
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("cross-site upload: got %d (%s), want 403", rec.Code, rec.Body.String())
	}
	if _, err := os.Stat(filepath.Join(dir, "files", "equipments", itoa(id), "files")); err == nil {
		t.Errorf("a file was stored")
	}
	if got := listDocs(t, e, id); len(got) != 0 {
		t.Errorf("%d files listed after the refused upload, want 0", len(got))
	}
	// The same upload from this site goes through.
	if rec := uploadDoc(t, e, id, "manual.pdf", []byte("%PDF-1.4")); rec.Code != http.StatusCreated {
		t.Errorf("same-site upload: got %d (%s), want 201", rec.Code, rec.Body.String())
	}
}

// Issue #45: when too many password checks wait for a hash slot, the extra
// sign-ins are refused with 429 and a short Retry-After, and are not counted.
func TestSignIn_TooManyPasswordChecksAtOnceAreRefused(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)

	const burst = 80
	codes := make([]int, burst)
	retry := make([]string, burst)
	var wg sync.WaitGroup
	for i := range burst {
		wg.Add(1)
		go func() {
			defer wg.Done()
			// Every attempt has its own IP and username: no wait applies.
			rec := attempt(e, "10.1."+itoa(i/200)+"."+itoa(i%200+1)+":1", "ghost"+itoa(i), "not the password")
			codes[i], retry[i] = rec.Code, rec.Header().Get("Retry-After")
		}()
	}
	wg.Wait()

	busy := 0
	for i, code := range codes {
		switch code {
		case http.StatusUnauthorized:
		case http.StatusTooManyRequests:
			busy++
			if retry[i] != "5" {
				t.Errorf("Retry-After = %q, want 5", retry[i])
			}
		default:
			t.Errorf("attempt %d: got %d, want 401 or 429", i, code)
		}
	}
	if busy == 0 {
		t.Errorf("no attempt was refused out of %d at once, want some 429", burst)
	}
	// A refused attempt is not counted: alice is not waiting.
	if rec := attempt(e, localClient, "alice", goodPassword); rec.Code != http.StatusNoContent {
		t.Errorf("sign in after the burst: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
}

// Issue #45: a successful Change password clears no earlier failure, but it
// is not a failure itself: it gives back its own attempt, as a sign-in does.
func TestGuessing_ASuccessfulPasswordChangeIsNotCountedAsAFailure(t *testing.T) {
	e, h, _ := newTestServer(t)
	freezeClock(h)
	seedAccount(t, h, "alice", goodPassword, true)
	cookie := signIn(t, e, "alice", goodPassword)

	failTimes(t, e, 4, "10.0.0.5:1", "alice")
	body := `{"current_password":"` + goodPassword + `","new_password":"a brand new passphrase"}`
	if rec := post(e, http.MethodPut, "/api/account/password", "10.0.0.5:1", body, cookie); rec.Code != http.StatusNoContent {
		t.Fatalf("change password: got %d (%s), want 204", rec.Code, rec.Body.String())
	}
	failTimes(t, e, 1, "10.0.0.5:1", "alice") // the 5th failure, not the 6th: no wait yet
	expectWaiting(t, attempt(e, "10.0.0.5:1", "alice", "a brand new passphrase"), "60")
}
