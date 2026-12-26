package config

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/clientip"
	"gopkg.in/yaml.v3"
)

func writeConfig(t *testing.T, dir, content string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, "config.yaml"), []byte(content), 0644); err != nil {
		t.Fatal(err)
	}
}

// Issue #227: new file listens on loopback.
func TestLoadFrom_NewFileListensOnLoopback(t *testing.T) {
	dir := t.TempDir()

	cfg, err := LoadFrom(dir)
	if err != nil {
		t.Fatalf("LoadFrom: %v", err)
	}
	if cfg.Server.Host != "127.0.0.1" {
		t.Errorf("Host = %q, want 127.0.0.1", cfg.Server.Host)
	}

	data, err := os.ReadFile(filepath.Join(dir, "config.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(data), "host: 127.0.0.1") {
		t.Errorf("created config.yaml has no host: 127.0.0.1:\n%s", data)
	}

	// Loading the file just created gives the same address.
	again, err := LoadFrom(dir)
	if err != nil {
		t.Fatalf("second LoadFrom: %v", err)
	}
	if again.Server.Host != "127.0.0.1" {
		t.Errorf("reloaded Host = %q, want 127.0.0.1", again.Server.Host)
	}
}

// Issue #227: existing file without host listens on every interface.
func TestLoadFrom_ExistingFileWithoutHostListensOnEveryInterface(t *testing.T) {
	dir := t.TempDir()
	writeConfig(t, dir, "server:\n  port: 4000\n")

	cfg, err := LoadFrom(dir)
	if err != nil {
		t.Fatalf("LoadFrom: %v", err)
	}
	if cfg.Server.Host != "" {
		t.Errorf("Host = %q, want \"\" (every interface)", cfg.Server.Host)
	}
	if cfg.Server.Port != 4000 {
		t.Errorf("Port = %d, want 4000", cfg.Server.Port)
	}
}

// Issue #227: host values.
func TestLoadFrom_HostValues(t *testing.T) {
	tests := []struct {
		name    string
		yaml    string
		want    string
		wantErr bool
	}{
		{"IPv4 address", `host: 192.168.1.20`, "192.168.1.20", false},
		{"loopback", `host: 127.0.0.1`, "127.0.0.1", false},
		{"IPv6 address", `host: "::1"`, "::1", false},
		{"every IPv4 interface", `host: 0.0.0.0`, "0.0.0.0", false},
		{"every interface, IPv6", `host: "::"`, "::", false},
		{"empty string", `host: ""`, "", false},
		{"host name", `host: localhost`, "", true},
		{"domain name", `host: maintenance.example.com`, "", true},
		{"address with port", `host: "127.0.0.1:3001"`, "", true},
		{"bracketed IPv6", `host: "[::1]"`, "", true},
		{"spaces around an address", `host: " 127.0.0.1"`, "", true},
		{"not a string", `host: 12`, "", true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dir := t.TempDir()
			writeConfig(t, dir, "server:\n  "+tt.yaml+"\n")

			cfg, err := LoadFrom(dir)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("LoadFrom accepted %s, want an error", tt.yaml)
				}
				if !strings.Contains(err.Error(), "server.host") {
					t.Errorf("error %q does not name server.host", err)
				}
				return
			}
			if err != nil {
				t.Fatalf("LoadFrom: %v", err)
			}
			if cfg.Server.Host != tt.want {
				t.Errorf("Host = %q, want %q", cfg.Server.Host, tt.want)
			}
		})
	}
}

// Issue #227: listen address.
func TestServer_ListenAddress(t *testing.T) {
	tests := []struct {
		host string
		port int
		want string
	}{
		{"", 3001, ":3001"},
		{"127.0.0.1", 3001, "127.0.0.1:3001"},
		{"0.0.0.0", 8080, "0.0.0.0:8080"},
		{"::1", 3001, "[::1]:3001"},
		{"::", 3001, "[::]:3001"},
	}
	for _, tt := range tests {
		s := Server{Host: tt.host, Port: tt.port}
		if got := s.ListenAddress(); got != tt.want {
			t.Errorf("ListenAddress(%q, %d) = %q, want %q", tt.host, tt.port, got, tt.want)
		}
	}
}

// trustsLoopbackOnly reports whether the trusted proxies are exactly what the
// default is: 127.0.0.0/8 and ::1.
func trustsLoopbackOnly(t *testing.T, cfg *Config) bool {
	t.Helper()
	r := func(remote string) *http.Request {
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		req.RemoteAddr = remote
		return req
	}
	p := cfg.Server.TrustedProxySet
	return p.FromTrustedProxy(r("127.0.0.1:1")) && p.FromTrustedProxy(r("127.8.8.8:1")) &&
		p.FromTrustedProxy(r("[::1]:1")) && !p.FromTrustedProxy(r("10.0.0.1:1")) && !p.FromTrustedProxy(r("192.168.1.1:1"))
}

// Issue #227: new file trusts loopback proxies.
func TestLoadFrom_NewFileTrustsLoopbackProxies(t *testing.T) {
	dir := t.TempDir()
	cfg, err := LoadFrom(dir)
	if err != nil {
		t.Fatalf("LoadFrom: %v", err)
	}
	if !trustsLoopbackOnly(t, cfg) {
		t.Errorf("a new install does not trust exactly loopback")
	}
	data, err := os.ReadFile(filepath.Join(dir, "config.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"trusted_proxies:", "- 127.0.0.0/8", "- ::1"} {
		if !strings.Contains(string(data), want) {
			t.Errorf("created config.yaml has no %q:\n%s", want, data)
		}
	}
	// The file just created reads back to the same list.
	again, err := LoadFrom(dir)
	if err != nil {
		t.Fatalf("second LoadFrom: %v", err)
	}
	if !trustsLoopbackOnly(t, again) {
		t.Errorf("the created file does not trust exactly loopback")
	}
}

// Issue #227: trusted proxies values.
func TestLoadFrom_TrustedProxiesValues(t *testing.T) {
	tests := []struct {
		name         string
		yaml         string
		wantLoopback bool // the default
		trusts       map[string]bool
		wantErr      bool
	}{
		{"key missing: loopback", "port: 3001", true, nil, false},
		{"empty list trusts nothing", "trusted_proxies: []", false, map[string]bool{"127.0.0.1:1": false, "[::1]:1": false, "10.0.0.1:1": false}, false},
		{"key without value trusts nothing", "trusted_proxies:", false, map[string]bool{"127.0.0.1:1": false}, false},
		{"addresses and CIDRs", "trusted_proxies: [\"10.0.0.0/8\", \"192.168.1.5\", \"fd00::/8\"]",
			false, map[string]bool{"10.1.2.3:1": true, "192.168.1.5:1": true, "192.168.1.6:1": false, "[fd00::1]:1": true, "127.0.0.1:1": false}, false},
		{"a host name", "trusted_proxies: [proxy.example.com]", false, nil, true},
		{"localhost", "trusted_proxies: [localhost]", false, nil, true},
		{"a bad prefix length", "trusted_proxies: [\"10.0.0.0/33\"]", false, nil, true},
		{"a bad address among good ones", "trusted_proxies: [\"10.0.0.1\", \"nope\"]", false, nil, true},
		{"not a list", "trusted_proxies: 10.0.0.1", false, nil, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dir := t.TempDir()
			writeConfig(t, dir, "server:\n  "+tt.yaml+"\n")
			cfg, err := LoadFrom(dir)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("LoadFrom accepted %s, want an error", tt.yaml)
				}
				if !strings.Contains(err.Error(), "trusted_proxies") && !strings.Contains(err.Error(), "invalid config.yaml") {
					t.Errorf("error %q does not name server.trusted_proxies", err)
				}
				return
			}
			if err != nil {
				t.Fatalf("LoadFrom: %v", err)
			}
			if tt.wantLoopback && !trustsLoopbackOnly(t, cfg) {
				t.Errorf("does not trust exactly loopback")
			}
			for remote, want := range tt.trusts {
				req := httptest.NewRequest(http.MethodGet, "/", nil)
				req.RemoteAddr = remote
				if got := cfg.Server.TrustedProxySet.FromTrustedProxy(req); got != want {
					t.Errorf("trusts %s = %v, want %v", remote, got, want)
				}
			}
		})
	}
}

// Issue #227: new file checks hosts and lists no name.
func TestLoadFrom_NewFileChecksHostsAndListsNoName(t *testing.T) {
	dir := t.TempDir()
	cfg, err := LoadFrom(dir)
	if err != nil {
		t.Fatalf("LoadFrom: %v", err)
	}
	if !cfg.Server.CheckHost || len(cfg.Server.Hostnames) != 0 {
		t.Errorf("CheckHost = %v, Hostnames = %v, want true and none", cfg.Server.CheckHost, cfg.Server.Hostnames)
	}
	data, err := os.ReadFile(filepath.Join(dir, "config.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"hostnames: []", "check_host: true"} {
		if !strings.Contains(string(data), want) {
			t.Errorf("created config.yaml has no %q:\n%s", want, data)
		}
	}
	again, err := LoadFrom(dir)
	if err != nil {
		t.Fatalf("second LoadFrom: %v", err)
	}
	if !again.Server.CheckHost || len(again.Server.Hostnames) != 0 {
		t.Errorf("the created file reads back as CheckHost = %v, Hostnames = %v", again.Server.CheckHost, again.Server.Hostnames)
	}
}

// Issue #227: hostnames and check host values.
func TestLoadFrom_HostnamesAndCheckHostValues(t *testing.T) {
	tests := []struct {
		name          string
		yaml          string
		wantCheck     bool
		wantHostnames []string
		wantErr       bool
	}{
		{"keys missing: checked, no name", "port: 3001", true, nil, false},
		{"names listed", "hostnames: [boat.local, Maintenance.Example.com]", true, []string{"boat.local", "Maintenance.Example.com"}, false},
		{"check_host false", "check_host: false", false, nil, false},
		{"check_host true", "check_host: true", true, nil, false},
		{"key without value keeps the check", "check_host:", true, nil, false},
		{"a name with a port", "hostnames: [\"boat.local:3001\"]", true, nil, true},
		{"a URL", "hostnames: [\"https://boat.local\"]", true, nil, true},
		{"not a list", "hostnames: boat.local", true, nil, true},
		{"check_host not a boolean", "check_host: sometimes", true, nil, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dir := t.TempDir()
			writeConfig(t, dir, "server:\n  "+tt.yaml+"\n")
			cfg, err := LoadFrom(dir)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("LoadFrom accepted %s, want an error", tt.yaml)
				}
				return
			}
			if err != nil {
				t.Fatalf("LoadFrom: %v", err)
			}
			if cfg.Server.CheckHost != tt.wantCheck {
				t.Errorf("CheckHost = %v, want %v", cfg.Server.CheckHost, tt.wantCheck)
			}
			if strings.Join(cfg.Server.Hostnames, ",") != strings.Join(tt.wantHostnames, ",") {
				t.Errorf("Hostnames = %v, want %v", cfg.Server.Hostnames, tt.wantHostnames)
			}
		})
	}
}

// Issue #227: builds the host check from hostnames.
func TestLoadFrom_BuildsTheHostCheckFromHostnames(t *testing.T) {
	dir := t.TempDir()
	writeConfig(t, dir, "server:\n  hostnames: [Boat.Local]\n")
	cfg, err := LoadFrom(dir)
	if err != nil {
		t.Fatalf("LoadFrom: %v", err)
	}
	e := echo.New()
	e.Use(cfg.Server.HostChecker.Middleware())
	e.GET("/", func(c echo.Context) error { return c.String(http.StatusOK, "ok") })
	for host, want := range map[string]int{"boat.local:3001": http.StatusOK, "127.0.0.1": http.StatusOK, "other.local": http.StatusMisdirectedRequest} {
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		req.Host = host
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		if rec.Code != want {
			t.Errorf("Host %q: status %d, want %d", host, rec.Code, want)
		}
	}
}

// Issue #227: the loopback default written in defaultYAML is the one clientip
// defines.
func TestDefaultYAML_TrustsTheClientipDefault(t *testing.T) {
	var cfg Config
	if err := yaml.Unmarshal([]byte(defaultYAML), &cfg); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(cfg.Server.TrustedProxies, clientip.DefaultEntries) {
		t.Errorf("defaultYAML trusts %v, clientip.DefaultEntries is %v", cfg.Server.TrustedProxies, clientip.DefaultEntries)
	}
}

// Issue #370: the MCP server is on unless config.yaml turns it off.
func TestLoadFrom_MCPEnabled(t *testing.T) {
	for name, tt := range map[string]struct {
		yaml string
		want bool
	}{
		"no section":    {"server:\n  port: 3001\n", true},
		"empty section": {"mcp:\n", true},
		"off":           {"mcp:\n  enabled: false\n", false},
		"new file":      {"", true},
	} {
		dir := t.TempDir()
		if tt.yaml != "" {
			if err := os.WriteFile(filepath.Join(dir, "config.yaml"), []byte(tt.yaml), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		cfg, err := LoadFrom(dir)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if cfg.MCP.Enabled != tt.want {
			t.Errorf("%s: enabled = %v, want %v", name, cfg.MCP.Enabled, tt.want)
		}
	}
}
