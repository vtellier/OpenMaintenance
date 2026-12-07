package handlers

import (
	"log"
	"math"
	"net/http"
	"net/netip"
	"strconv"
	"strings"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/accounts"
)

const plainHTTPRefused = "Use HTTPS to sign in: your password would cross the network unencrypted."

// sharedAddressSpace is 100.64.0.0/10, which Tailscale uses: its traffic is
// already encrypted.
var sharedAddressSpace = netip.MustParsePrefix("100.64.0.0/10")

// clientAddr is the address of the client: the connection's, or the one a
// trusted proxy reports (doc/server.md, Trusted proxies). c.RealIP() is not
// used: without an IPExtractor, Echo believes any client's X-Forwarded-For.
func (h *Handler) clientAddr(r *http.Request) (netip.Addr, bool) {
	addr, err := netip.ParseAddr(h.TrustedProxies.ClientIP(r))
	if err != nil {
		return netip.Addr{}, false
	}
	return addr.Unmap(), true
}

// isPrivateAddr reports whether addr is loopback, private, link-local or in
// the shared address space (doc/accounts.md, Plain HTTP).
func isPrivateAddr(addr netip.Addr) bool {
	return addr.IsLoopback() || addr.IsPrivate() || addr.IsLinkLocalUnicast() || sharedAddressSpace.Contains(addr)
}

// refusePlainHTTP answers 403 to a request that carries a password over plain
// HTTP from a public address, unless config.yaml allows it. It reports
// whether it answered. A request counts as HTTPS when it arrived over TLS or a
// trusted proxy says so (clientip.Trusted.IsHTTPS).
func (h *Handler) refusePlainHTTP(ctx echo.Context) (bool, error) {
	r := ctx.Request()
	if h.AllowInsecureSignIn || h.TrustedProxies.IsHTTPS(r) {
		return false, nil
	}
	if addr, ok := h.clientAddr(r); ok && isPrivateAddr(addr) {
		return false, nil
	}
	return true, ctx.JSON(http.StatusForbidden, errorBody(plainHTTPRefused))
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
	ip := r.RemoteAddr
	if addr, ok := h.clientAddr(r); ok {
		ip = addr.String()
	}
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

// reserveAttempt answers 429 with Retry-After to an attempt that must still
// wait, before its password is checked. Otherwise it counts the attempt as a
// failure at once, so that parallel attempts cannot slip past the check
// before any failure counts; guessSucceeded takes the count back. It reports
// whether it answered.
func (h *Handler) reserveAttempt(ctx echo.Context, g guess) (accounts.Reservation, bool, error) {
	wait, reservation := h.guessLimiter().Reserve(h.now(), g.keys()...)
	if wait <= 0 {
		return reservation, false, nil
	}
	ctx.Response().Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(wait.Seconds()))))
	return accounts.Reservation{}, true, ctx.JSON(http.StatusTooManyRequests, errorBody("Too many failed attempts. Try again later."))
}

// guessFailed logs a failure on one line that tools such as fail2ban can
// match; reserveAttempt already counted it. The username is quoted: it cannot
// forge a line.
func (h *Handler) guessFailed(g guess) {
	log.Printf("sign-in failed: username=%q ip=%s", g.username, g.ip)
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
	return ctx.JSON(http.StatusTooManyRequests, errorBody("Too many requests at once. Try again in a moment."))
}
