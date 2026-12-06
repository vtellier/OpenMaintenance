package handlers

import (
	"net"
	"net/http"
	"net/netip"

	"github.com/labstack/echo/v4"
)

const plainHTTPRefused = "Use HTTPS to sign in: your password would cross the network unencrypted."

// sharedAddressSpace is 100.64.0.0/10, which Tailscale uses: its traffic is
// already encrypted.
var sharedAddressSpace = netip.MustParsePrefix("100.64.0.0/10")

// clientAddr is the address of the connection. A forwarded header is not
// believed until trusted proxies exist (#227).
func clientAddr(r *http.Request) (netip.Addr, bool) {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	addr, err := netip.ParseAddr(host)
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
// whether it answered. A request counts as HTTPS when it arrived over TLS.
func (h *Handler) refusePlainHTTP(ctx echo.Context) (bool, error) {
	r := ctx.Request()
	if h.AllowInsecureSignIn || r.TLS != nil {
		return false, nil
	}
	if addr, ok := clientAddr(r); ok && isPrivateAddr(addr) {
		return false, nil
	}
	return true, ctx.JSON(http.StatusForbidden, errorBody(plainHTTPRefused))
}
