package handlers

import (
	"log"
	"math"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/accounts"
	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

var errPlainHTTP = apierror.New(generated.ErrorCodeHttpsRequired, "Use HTTPS to sign in: your password would cross the network unencrypted.", nil)

var errTooBusy = apierror.New(generated.ErrorCodeTooBusy, "Too many requests at once. Try again in a moment.", nil)

var errTooManyAttempts = apierror.New(generated.ErrorCodeTooManyAttempts, "Too many failed attempts. Try again later.", nil)

// sharedAddressSpace is 100.64.0.0/10, which Tailscale uses: its traffic is
// already encrypted.
var sharedAddressSpace = netip.MustParsePrefix("100.64.0.0/10")

// isPrivateAddr reports whether addr is loopback, private, link-local or in
// the shared address space (doc/accounts.md, Plain HTTP).
func isPrivateAddr(addr netip.Addr) bool {
	return addr.IsLoopback() || addr.IsPrivate() || addr.IsLinkLocalUnicast() || sharedAddressSpace.Contains(addr)
}

// refusePlainHTTP answers 403 to a request that carries a password or a
// second-factor code over plain HTTP from a public address, unless config.yaml
// allows it. It reports whether it answered. A request counts as HTTPS when it
// arrived over TLS or a trusted proxy says so (clientip.Trusted.IsHTTPS).
func (h *Handler) refusePlainHTTP(ctx echo.Context) (bool, error) {
	if !h.crossesInClear(ctx.Request()) {
		return false, nil
	}
	return true, refuse(ctx, http.StatusForbidden, errPlainHTTP)
}

// crossesInClear reports whether a secret in this request crossed a public
// network unencrypted, which config.yaml can allow.
func (h *Handler) crossesInClear(r *http.Request) bool {
	if h.AllowInsecureSignIn || h.TrustedProxies.IsHTTPS(r) {
		return false
	}
	// The address of the client, not of a trusted proxy in front of it. c.RealIP()
	// is not used: the address comes from clientip, which only reads X-Forwarded-For
	// from a trusted proxy and does not depend on how Echo is configured.
	addr, ok := h.TrustedProxies.Addr(r)
	return !ok || !isPrivateAddr(addr)
}

// maxKeyedName bounds the part of a submitted username that is counted and
// logged: a valid username has 32 characters at most.
const maxKeyedName = 64

// guess is who an attempt to guess a password is counted against: a client
// IP and a username, whether the username exists or not.
type guess struct {
	ip, username string
}

// guessOf names the client and the username of an attempt. The username is
// lower-cased: "Alice" and "alice" are one account.
func (h *Handler) guessOf(r *http.Request, username string) guess {
	ip := h.clientIP(r)
	username = strings.ToLower(username)
	if len(username) > maxKeyedName {
		username = username[:maxKeyedName]
	}
	return guess{ip: ip, username: username}
}

func (g guess) keys() []string { return []string{"ip:" + g.ip, "user:" + g.username} }

func (h *Handler) guessLimiter() *accounts.GuessLimiter {
	h.guessOnce.Do(func() { h.guesses = accounts.NewGuessLimiter() })
	return h.guesses
}

// reserveOn answers 429 with Retry-After to an attempt that must still
// wait, before its password is checked. Otherwise it counts the attempt as a
// failure at once, so that parallel attempts cannot slip past the check
// before any failure counts; guessSucceeded takes the count back. It reports
// whether it answered.
func (h *Handler) reserveOn(ctx echo.Context, l *accounts.GuessLimiter, keys ...string) (accounts.Reservation, bool, error) {
	wait, reservation := l.Reserve(h.now(), keys...)
	if wait <= 0 {
		return reservation, false, nil
	}
	ctx.Response().Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(wait.Seconds()))))
	return accounts.Reservation{}, true, refuse(ctx, http.StatusTooManyRequests, errTooManyAttempts)
}

// linkCounter is the counter of the link routes (set-password links, invite
// links): invalid tokens, per client IP. It follows the waits of the guessing
// protection but is kept apart from the sign-in counters, so reloading an
// expired link never makes sign-in wait (doc/accounts.md, Set-password links).
func (h *Handler) linkCounter() *accounts.GuessLimiter {
	h.linkOnce.Do(func() { h.linkGuesses = accounts.NewGuessLimiter() })
	return h.linkGuesses
}

// reserveLinkAttempt answers 429 to a link route while the client IP waits,
// before the token is looked up. Otherwise it counts the attempt as a failure
// at once; linkValid takes the count back when the token was valid. It
// reports whether it answered.
func (h *Handler) reserveLinkAttempt(ctx echo.Context) (accounts.Reservation, bool, error) {
	return h.reserveOn(ctx, h.linkCounter(), h.linkKey(ctx.Request()))
}

// linkKey is what the link counter counts by: the client IP.
func (h *Handler) linkKey(r *http.Request) string {
	return "ip:" + h.clientIP(r)
}

// linkValid gives back the reservation of an attempt whose token was valid.
func (h *Handler) linkValid(r accounts.Reservation) {
	h.linkCounter().Release(r)
}

// linkFailed counts an attempt as a failure that was not reserved: a link
// that was valid when looked up and used up since.
func (h *Handler) linkFailed(ctx echo.Context, now time.Time) {
	h.linkCounter().Fail(now, h.linkKey(ctx.Request()))
}

// clientIP is the address of the client, not of a trusted proxy in front of it.
func (h *Handler) clientIP(r *http.Request) string {
	if addr, ok := h.TrustedProxies.Addr(r); ok {
		return addr.String()
	}
	return r.RemoteAddr
}

// guessFailed logs a failure on one line that tools such as fail2ban can
// match; reserveOn already counted it. The username is quoted: it cannot
// forge a line.
func (h *Handler) guessFailed(g guess) {
	log.Printf("sign-in failed: username=%q ip=%s", g.username, g.ip)
}

// guessFailedAt is guessFailed with the step named at the end of the line,
// so one filter matches the password and the code (doc/accounts.md,
// "Guessing protection for codes").
func (h *Handler) guessFailedAt(g guess, step string) {
	log.Printf("sign-in failed: username=%q ip=%s step=%s", g.username, g.ip, step)
}

// guessSucceeded gives back the reservation of this attempt; the failures
// before it keep counting.
func (h *Handler) guessSucceeded(r accounts.Reservation) {
	h.guessLimiter().Release(r)
}

// tooBusy answers 429 with a short Retry-After: too many password checks wait
// for a hash slot.
func tooBusy(ctx echo.Context) error {
	ctx.Response().Header().Set("Retry-After", strconv.Itoa(int(accounts.BusyRetryAfter.Seconds())))
	return refuse(ctx, http.StatusTooManyRequests, errTooBusy)
}
