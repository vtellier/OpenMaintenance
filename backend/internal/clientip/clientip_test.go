package clientip

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func request(remote string, xff []string, realIP string) *http.Request {
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.RemoteAddr = remote
	for _, v := range xff {
		req.Header.Add("X-Forwarded-For", v)
	}
	if realIP != "" {
		req.Header.Set("X-Real-IP", realIP)
	}
	return req
}

func mustParse(t *testing.T, entries ...string) Trusted {
	t.Helper()
	trusted, err := ParseTrusted(entries)
	if err != nil {
		t.Fatalf("ParseTrusted(%q): %v", entries, err)
	}
	return trusted
}

// Issue #227: doc/server.md, Trusted proxies: the client IP.
func TestClientIP_FromTrustedProxies(t *testing.T) {
	loopback := []string{"127.0.0.0/8", "::1"}
	tests := []struct {
		name    string
		trusted []string
		remote  string
		xff     []string
		realIP  string
		want    string
	}{
		{"no proxy, no header", loopback, "203.0.113.7:4000", nil, "", "203.0.113.7"},
		{"untrusted client cannot forge X-Forwarded-For", loopback, "203.0.113.7:4000", []string{"198.51.100.1"}, "", "203.0.113.7"},
		{"untrusted client cannot forge X-Real-IP", loopback, "203.0.113.7:4000", nil, "198.51.100.1", "203.0.113.7"},
		{"trusted proxy reports the client", loopback, "127.0.0.1:5000", []string{"203.0.113.7"}, "", "203.0.113.7"},
		{"trusted proxy over IPv6", loopback, "[::1]:5000", []string{"203.0.113.7"}, "", "203.0.113.7"},
		{"trusted proxy, header missing", loopback, "127.0.0.1:5000", nil, "", "127.0.0.1"},
		{"X-Real-IP is ignored from a trusted proxy", loopback, "127.0.0.1:5000", nil, "203.0.113.7", "127.0.0.1"},
		{"X-Real-IP does not override X-Forwarded-For", loopback, "127.0.0.1:5000", []string{"203.0.113.7"}, "198.51.100.1", "203.0.113.7"},
		{"right-most address that is not trusted", loopback, "127.0.0.1:5000", []string{"198.51.100.1, 203.0.113.7"}, "", "203.0.113.7"},
		{"a forged left-most address does not count", loopback, "127.0.0.1:5000", []string{"1.2.3.4, 203.0.113.7"}, "", "203.0.113.7"},
		{"trusted hops are skipped", []string{"127.0.0.0/8", "10.0.0.0/8"}, "127.0.0.1:5000", []string{"203.0.113.7, 10.1.2.3, 10.4.5.6"}, "", "203.0.113.7"},
		{"every address trusted", loopback, "127.0.0.1:5000", []string{"127.0.0.2, 127.0.0.3"}, "", "127.0.0.1"},
		{"several header lines are one list", loopback, "127.0.0.1:5000", []string{"198.51.100.1", "203.0.113.7"}, "", "203.0.113.7"},
		{"spaces around the addresses", loopback, "127.0.0.1:5000", []string{"  203.0.113.7 ,127.0.0.2 "}, "", "203.0.113.7"},
		{"a private client behind the proxy is still the client", loopback, "127.0.0.1:5000", []string{"192.168.1.20"}, "", "192.168.1.20"},
		{"private network is not trusted by default", loopback, "192.168.1.5:5000", []string{"203.0.113.7"}, "", "192.168.1.5"},
		{"an empty list trusts nothing", []string{}, "127.0.0.1:5000", []string{"203.0.113.7"}, "", "127.0.0.1"},
		{"a single trusted address", []string{"192.168.1.5"}, "192.168.1.5:5000", []string{"203.0.113.7"}, "", "203.0.113.7"},
		{"another address of the same network is not trusted", []string{"192.168.1.5"}, "192.168.1.6:5000", []string{"203.0.113.7"}, "", "192.168.1.6"},
		{"a CIDR", []string{"192.168.1.0/24"}, "192.168.1.200:5000", []string{"203.0.113.7"}, "", "203.0.113.7"},
		{"an IPv6 CIDR", []string{"fd00::/8"}, "[fd12::1]:5000", []string{"2001:db8::7"}, "", "2001:db8::7"},
		{"IPv4-mapped connection address", loopback, "[::ffff:127.0.0.1]:5000", []string{"203.0.113.7"}, "", "203.0.113.7"},
		{"IPv4-mapped client address", loopback, "127.0.0.1:5000", []string{"::ffff:203.0.113.7"}, "", "203.0.113.7"},
		{"garbage from a trusted proxy is not believed", loopback, "127.0.0.1:5000", []string{"not an address"}, "", "127.0.0.1"},
		{"garbage right of the client is not skipped", loopback, "127.0.0.1:5000", []string{"203.0.113.7, garbage"}, "", "127.0.0.1"},
		{"an empty entry is garbage", loopback, "127.0.0.1:5000", []string{"203.0.113.7,"}, "", "127.0.0.1"},
		{"entry with a port", loopback, "127.0.0.1:5000", []string{"203.0.113.7:4321"}, "", "203.0.113.7"},
		{"IPv6 entry with a port", loopback, "127.0.0.1:5000", []string{"[2001:db8::7]:443"}, "", "2001:db8::7"},
		{"bracketed IPv6 entry", loopback, "127.0.0.1:5000", []string{"[2001:db8::7]"}, "", "2001:db8::7"},
		{"trusted entry with a port is skipped", loopback, "127.0.0.1:5000", []string{"203.0.113.7, 127.0.0.2:80"}, "", "203.0.113.7"},
		{"zone of a link-local address is dropped", []string{"fe80::/10"}, "[fe80::1%eth0]:5000", []string{"2001:db8::7"}, "", "2001:db8::7"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			trusted := mustParse(t, tt.trusted...)
			if got := trusted.ClientIP(request(tt.remote, tt.xff, tt.realIP)); got != tt.want {
				t.Errorf("ClientIP = %q, want %q", got, tt.want)
			}
		})
	}
}

// Issue #227: zero value trusts nothing.
func TestTrusted_ZeroValueTrustsNothing(t *testing.T) {
	var trusted Trusted
	req := request("127.0.0.1:5000", []string{"203.0.113.7"}, "")
	if got := trusted.ClientIP(req); got != "127.0.0.1" {
		t.Errorf("ClientIP = %q, want 127.0.0.1", got)
	}
	if trusted.FromTrustedProxy(req) {
		t.Errorf("a zero Trusted trusted the connection")
	}
}

// Issue #227: by connection address.
func TestFromTrustedProxy_ByConnectionAddress(t *testing.T) {
	trusted := mustParse(t, "127.0.0.0/8", "::1")
	for _, tt := range []struct {
		name   string
		remote string
		want   bool
	}{
		{"loopback IPv4", "127.0.0.1:1", true},
		{"loopback IPv6", "[::1]:1", true},
		{"private address", "10.0.0.1:1", false},
		{"public address", "203.0.113.7:1", false},
		{"garbage", "garbage", false},
		{"empty", "", false},
		{"no port is still an address", "127.0.0.1", true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			if got := trusted.FromTrustedProxy(request(tt.remote, nil, "")); got != tt.want {
				t.Errorf("FromTrustedProxy(%q) = %v, want %v", tt.remote, got, tt.want)
			}
		})
	}
}

// Issue #227: Addr is the same rule as ClientIP, as an address.
func TestTrusted_AddrIsTheClientIPAsAnAddress(t *testing.T) {
	trusted := mustParse(t, "127.0.0.0/8")
	addr, ok := trusted.Addr(request("127.0.0.1:5000", []string{"203.0.113.7"}, ""))
	if !ok || addr.String() != "203.0.113.7" {
		t.Errorf("Addr = %v, %v, want 203.0.113.7", addr, ok)
	}
	if _, ok := trusted.Addr(request("garbage", nil, "")); ok {
		t.Errorf("Addr of a connection that is not an IP address reported ok")
	}
	if got := trusted.ClientIP(request("garbage", nil, "")); got != "garbage" {
		t.Errorf("ClientIP = %q, want RemoteAddr as is", got)
	}
}

// Issue #227: accepts addresses and CIDRs only.
func TestParseTrusted_AcceptsAddressesAndCIDRsOnly(t *testing.T) {
	for _, entry := range []string{"127.0.0.1", "10.0.0.0/8", "::1", "fd00::/8", "::ffff:10.0.0.1", " 10.0.0.1 "} {
		t.Run("accepts "+entry, func(t *testing.T) {
			if _, err := ParseTrusted([]string{entry}); err != nil {
				t.Errorf("ParseTrusted(%q): %v", entry, err)
			}
		})
	}
	for _, entry := range []string{"", "localhost", "proxy.example.com", "10.0.0.0/33", "10.0.0.0/", "10.0.0.1/8x", "256.0.0.1", "::ffff:10.0.0.0/104", "*"} {
		t.Run("refuses "+entry, func(t *testing.T) {
			if _, err := ParseTrusted([]string{entry}); err == nil {
				t.Errorf("ParseTrusted(%q) was accepted", entry)
			}
		})
	}
}

// Issue #227: is loopback.
func TestDefault_IsLoopback(t *testing.T) {
	trusted := Default()
	for _, tt := range []struct {
		name   string
		remote string
		want   bool
	}{
		{"loopback IPv4", "127.0.0.1:1", true},
		{"any 127.x address", "127.9.9.9:1", true},
		{"loopback IPv6", "[::1]:1", true},
		{"private address", "10.0.0.1:1", false},
		{"link-local IPv6", "[fe80::1]:1", false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			if got := trusted.FromTrustedProxy(request(tt.remote, nil, "")); got != tt.want {
				t.Errorf("Default trusts %q = %v, want %v", tt.remote, got, tt.want)
			}
		})
	}
}
