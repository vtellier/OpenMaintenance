// Package clientip decides which address a request comes from, and whether
// its forwarded headers can be believed (doc/server.md, Trusted proxies).
//
// Forwarded headers are believed only when the connection comes from a
// trusted proxy. Echo's own fallback, which believes X-Forwarded-For and
// X-Real-IP from any client, and its trust of private networks are never used.
package clientip

import (
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"strings"

	"github.com/labstack/echo/v4"
)

// Trusted is the list of proxies whose forwarded headers are believed. The
// zero value trusts nothing.
type Trusted []netip.Prefix

// DefaultEntries is what a missing server.trusted_proxies trusts: loopback
// only, so a proxy on the same machine works as is. It is the one place the
// default is written in Go; config's defaultYAML repeats it as text, and a
// test keeps the two equal.
var DefaultEntries = []string{"127.0.0.0/8", "::1"}

// Default is DefaultEntries, parsed.
func Default() Trusted {
	trusted, err := ParseTrusted(DefaultEntries)
	if err != nil {
		panic(err)
	}
	return trusted
}

// ParseTrusted reads IP addresses and CIDRs. It refuses anything else, host
// names included.
func ParseTrusted(entries []string) (Trusted, error) {
	trusted := make(Trusted, 0, len(entries))
	for _, entry := range entries {
		prefix, err := parseEntry(strings.TrimSpace(entry))
		if err != nil {
			return nil, fmt.Errorf("%q is not an IP address or a CIDR (%w)", entry, err)
		}
		trusted = append(trusted, prefix)
	}
	return trusted, nil
}

func parseEntry(entry string) (netip.Prefix, error) {
	if strings.Contains(entry, "/") {
		prefix, err := netip.ParsePrefix(entry)
		if err != nil {
			return netip.Prefix{}, err
		}
		if prefix.Addr().Is4In6() {
			return netip.Prefix{}, fmt.Errorf("write an IPv4-mapped network as IPv4")
		}
		return prefix.Masked(), nil
	}
	addr, err := netip.ParseAddr(entry)
	if err != nil {
		return netip.Prefix{}, err
	}
	addr = normalize(addr)
	return netip.PrefixFrom(addr, addr.BitLen()), nil
}

// normalize makes an IPv4-mapped IPv6 address an IPv4 one and drops the zone,
// so that an address compares the same however it was written.
func normalize(addr netip.Addr) netip.Addr {
	return addr.WithZone("").Unmap()
}

func (t Trusted) contains(addr netip.Addr) bool {
	for _, prefix := range t {
		if prefix.Contains(addr) {
			return true
		}
	}
	return false
}

// connectionAddr is the address the connection comes from.
func connectionAddr(r *http.Request) (netip.Addr, bool) {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	addr, err := netip.ParseAddr(host)
	if err != nil {
		return netip.Addr{}, false
	}
	return normalize(addr), true
}

// FromTrustedProxy reports whether the connection comes from a trusted proxy,
// so that its X-Forwarded-For and X-Forwarded-Proto can be believed.
func (t Trusted) FromTrustedProxy(r *http.Request) bool {
	addr, ok := connectionAddr(r)
	return ok && t.contains(addr)
}

// IsHTTPS reports whether the request came over HTTPS: over TLS, or from a
// trusted proxy that sends X-Forwarded-Proto: https. From anyone else the
// header is ignored. Anything but a single "https" (any case) from the proxy
// does not count: a list such as "https, http" or a second header line is
// doubtful, and doubt means plain HTTP. Echo's c.Scheme() trusts the forwarded
// headers only from private and loopback peers, which is not the configured
// trusted-proxy list, so nothing uses it.
func (t Trusted) IsHTTPS(r *http.Request) bool {
	if r.TLS != nil {
		return true
	}
	if !t.FromTrustedProxy(r) {
		return false
	}
	values := r.Header.Values(echo.HeaderXForwardedProto)
	return len(values) == 1 && strings.EqualFold(strings.TrimSpace(values[0]), "https")
}

// parseHop reads an X-Forwarded-For entry: an address, or one with a port
// (1.2.3.4:5678, [2001:db8::1]:443) or in brackets ([2001:db8::1]).
func parseHop(hop string) (netip.Addr, error) {
	if addr, err := netip.ParseAddr(hop); err == nil {
		return addr, nil
	}
	if ap, err := netip.ParseAddrPort(hop); err == nil {
		return ap.Addr(), nil
	}
	if strings.HasPrefix(hop, "[") && strings.HasSuffix(hop, "]") {
		return netip.ParseAddr(hop[1 : len(hop)-1])
	}
	return netip.Addr{}, fmt.Errorf("%q is not an IP address", hop)
}

// Addr is the address of the client:
//   - from a trusted proxy, the right-most address of X-Forwarded-For that is
//     not trusted;
//   - otherwise, and when every address is trusted, the header is missing or
//     an address in it is not an IP address, the connection's address.
//
// X-Real-IP is never read. ok is false when the connection's address is not
// an IP address.
func (t Trusted) Addr(r *http.Request) (addr netip.Addr, ok bool) {
	conn, ok := connectionAddr(r)
	if !ok || !t.contains(conn) {
		return conn, ok
	}
	hops := strings.Split(strings.Join(r.Header.Values(echo.HeaderXForwardedFor), ","), ",")
	for i := len(hops) - 1; i >= 0; i-- {
		hop := strings.TrimSpace(hops[i])
		if hop == "" && len(hops) == 1 {
			break // no header at all
		}
		addr, err := parseHop(hop)
		if err != nil {
			return conn, true
		}
		if addr = normalize(addr); !t.contains(addr) {
			return addr, true
		}
	}
	return conn, true
}

// ClientIP is Addr as a string, the rule of an Echo IPExtractor (e.IPExtractor
// = trusted.ClientIP): Echo then uses it for c.RealIP() and the request log.
// When the connection's address is not an IP address, it is RemoteAddr as is.
func (t Trusted) ClientIP(r *http.Request) string {
	addr, ok := t.Addr(r)
	if !ok {
		return r.RemoteAddr
	}
	return addr.String()
}
