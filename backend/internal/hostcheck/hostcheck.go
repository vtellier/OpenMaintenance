// Package hostcheck answers only to the host names the instance is meant to
// have (doc/server.md, Host names). It stops a malicious website from
// reaching an instance on the visitor's network under the site's own domain
// name (DNS rebinding).
package hostcheck

import (
	"fmt"
	"log"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"

	"github.com/labstack/echo/v4"
)

// logInterval is the least time between two logged refusals, so that a
// scanner cannot flood the log with them. The request log still has its own
// line for each request.
const logInterval = time.Minute

// maxShownName cuts a long name short in the body and the log.
const maxShownName = 100

// Checker decides which Host headers are served.
type Checker struct {
	names map[string]bool

	now  func() time.Time
	logf func(format string, args ...any)

	mu      sync.Mutex
	lastLog time.Time
}

// New reads server.hostnames. Names are compared without case. An entry that
// is not a bare host name (empty, with a port, a scheme, a path or a space)
// is refused, so a typo is not silently ignored.
func New(hostnames []string) (*Checker, error) {
	names := make(map[string]bool, len(hostnames))
	for _, entry := range hostnames {
		name := strings.ToLower(strings.TrimSpace(entry))
		if name == "" || strings.ContainsAny(name, ":/[] \t") {
			return nil, fmt.Errorf("%q is not a host name (write the name only: no port, scheme or path)", entry)
		}
		names[name] = true
	}
	return &Checker{names: names, now: time.Now, logf: log.Printf}, nil
}

// hostName is the Host header without its port, in lower case. An IPv6
// address comes out without its brackets.
func hostName(hostHeader string) string {
	h := strings.ToLower(hostHeader)
	if strings.HasPrefix(h, "[") {
		if end := strings.Index(h, "]"); end > 0 {
			return h[1:end]
		}
		return h
	}
	if i := strings.LastIndex(h, ":"); i >= 0 && strings.Count(h, ":") == 1 {
		return h[:i]
	}
	return h
}

func (c *Checker) serves(name string) bool {
	if name == "localhost" || c.names[name] {
		return true
	}
	_, err := netip.ParseAddr(name)
	return err == nil
}

// shown makes a name safe to print: visible ASCII only, without quotes or
// markup, and not too long.
func shown(name string) string {
	var b strings.Builder
	for i, r := range name {
		if i >= maxShownName {
			b.WriteString("...")
			break
		}
		if r < 0x21 || r > 0x7e || strings.ContainsRune(`"<>&\`, r) {
			r = '?'
		}
		b.WriteRune(r)
	}
	return b.String()
}

// logRefusal logs at most one line a minute.
func (c *Checker) logRefusal(name string) {
	c.mu.Lock()
	now := c.now()
	if !c.lastLog.IsZero() && now.Sub(c.lastLog) < logInterval {
		c.mu.Unlock()
		return
	}
	c.lastLog = now
	c.mu.Unlock()
	c.logf("host check: refused a request for the name %q (add it to server.hostnames to serve it)", name)
}

// Middleware answers 421 to a request whose Host is not served. It belongs
// before every route, the web UI's files included.
func (c *Checker) Middleware() echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(ctx echo.Context) error {
			name := hostName(ctx.Request().Host)
			if c.serves(name) {
				return next(ctx)
			}
			name = shown(name)
			c.logRefusal(name)
			ctx.Response().Header().Set("X-Content-Type-Options", "nosniff")
			return ctx.String(http.StatusMisdirectedRequest, fmt.Sprintf(
				"This OpenMaintenance does not answer to the name %q.\n"+
					"If it should, add it to server.hostnames in config.yaml, then restart.\n", name))
		}
	}
}
