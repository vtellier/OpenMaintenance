package config

import (
	"strings"
	"testing"
)

const refusalTail = `Choose one:
  1. create an account:  openmaintenance account add <username> --admin
  2. listen on this machine only:  server.host: 127.0.0.1 in config.yaml
  3. stay open on purpose:  server.allow_open_access: true in config.yaml`

// Issue #228: the rule that decides whether the server may start.
func TestCheckOpenAccess_Outcome(t *testing.T) {
	tests := []struct {
		name       string
		hasAccount bool
		host       string
		allowOpen  bool
		want       OpenAccessOutcome
	}{
		{"account, every interface", true, "", false, OpenAccessStart},
		{"account, LAN address", true, "192.168.1.20", false, OpenAccessStart},
		{"account, opt-in on: the opt-in is not needed, no warning", true, "", true, OpenAccessStart},
		{"no account, 127.0.0.1", false, "127.0.0.1", false, OpenAccessStart},
		{"no account, 127.0.0.2 (127.0.0.0/8)", false, "127.0.0.2", false, OpenAccessStart},
		{"no account, 127.255.255.255", false, "127.255.255.255", false, OpenAccessStart},
		{"no account, ::1", false, "::1", false, OpenAccessStart},
		{"no account, ::ffff:127.0.0.1", false, "::ffff:127.0.0.1", false, OpenAccessStart},
		{"no account, loopback, opt-in on: no warning", false, "127.0.0.1", true, OpenAccessStart},
		{"no account, empty host", false, "", false, OpenAccessRefuse},
		{"no account, 0.0.0.0", false, "0.0.0.0", false, OpenAccessRefuse},
		{"no account, ::", false, "::", false, OpenAccessRefuse},
		{"no account, LAN address", false, "192.168.1.20", false, OpenAccessRefuse},
		{"no account, public address", false, "203.0.113.7", false, OpenAccessRefuse},
		{"no account, global IPv6", false, "2001:db8::1", false, OpenAccessRefuse},
		{"no account, 128.0.0.1 is not loopback", false, "128.0.0.1", false, OpenAccessRefuse},
		{"no account, every interface, opt-in on", false, "", true, OpenAccessWarn},
		{"no account, 0.0.0.0, opt-in on", false, "0.0.0.0", true, OpenAccessWarn},
		{"no account, LAN address, opt-in on", false, "192.168.1.20", true, OpenAccessWarn},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := Server{Host: tt.host, Port: 3001, AllowOpenAccess: tt.allowOpen}.CheckOpenAccess(tt.hasAccount)
			if got.Outcome != tt.want {
				t.Errorf("CheckOpenAccess(%v, %q, %v).Outcome = %v, want %v", tt.hasAccount, tt.host, tt.allowOpen, got.Outcome, tt.want)
			}
		})
	}
}

// Issue #228: the refusal message of doc/server.md, word for word.
func TestCheckOpenAccess_RefusalMessage(t *testing.T) {
	tests := []struct {
		name string
		host string
		want string
	}{
		{"every interface (empty)", "", "OpenMaintenance has no account, and it listens on every interface: anyone who reaches it could read and change all the data.\n" + refusalTail},
		{"every interface (0.0.0.0)", "0.0.0.0", "OpenMaintenance has no account, and it listens on every interface: anyone who reaches it could read and change all the data.\n" + refusalTail},
		{"every interface (::)", "::", "OpenMaintenance has no account, and it listens on every interface: anyone who reaches it could read and change all the data.\n" + refusalTail},
		{"a single address", "192.168.1.20", "OpenMaintenance has no account, and it listens on 192.168.1.20: anyone who reaches it could read and change all the data.\n" + refusalTail},
		{"a single IPv6 address", "2001:db8::1", "OpenMaintenance has no account, and it listens on 2001:db8::1: anyone who reaches it could read and change all the data.\n" + refusalTail},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := Server{Host: tt.host, Port: 3001}.CheckOpenAccess(false)
			if got.Message != tt.want {
				t.Errorf("Message =\n%s\nwant\n%s", got.Message, tt.want)
			}
		})
	}
}

// Issue #228: the warning line logged on every start with the opt-in.
func TestCheckOpenAccess_WarningMessage(t *testing.T) {
	tests := []struct {
		name string
		host string
		port int
		want string
	}{
		{"a single address", "192.168.1.20", 3001, "warning: no account and server.allow_open_access is on: anyone who reaches 192.168.1.20:3001 can use this OpenMaintenance"},
		{"a single IPv6 address is bracketed", "2001:db8::1", 8080, "warning: no account and server.allow_open_access is on: anyone who reaches [2001:db8::1]:8080 can use this OpenMaintenance"},
		{"every interface (empty)", "", 3001, "warning: no account and server.allow_open_access is on: anyone who reaches port 3001 on every interface can use this OpenMaintenance"},
		{"every interface (0.0.0.0)", "0.0.0.0", 8080, "warning: no account and server.allow_open_access is on: anyone who reaches port 8080 on every interface can use this OpenMaintenance"},
		{"every interface (::)", "::", 3001, "warning: no account and server.allow_open_access is on: anyone who reaches port 3001 on every interface can use this OpenMaintenance"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := Server{Host: tt.host, Port: tt.port, AllowOpenAccess: true}.CheckOpenAccess(false)
			if got.Message != tt.want {
				t.Errorf("Message = %q, want %q", got.Message, tt.want)
			}
		})
	}
}

// Issue #228: nothing to say when the server starts without a warning.
func TestCheckOpenAccess_NoMessageWhenStartingCleanly(t *testing.T) {
	tests := []struct {
		name       string
		hasAccount bool
		host       string
		allowOpen  bool
	}{
		{"account, every interface", true, "", false},
		{"no account, loopback, opt-in on", false, "127.0.0.1", true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := Server{Host: tt.host, Port: 3001, AllowOpenAccess: tt.allowOpen}.CheckOpenAccess(tt.hasAccount)
			if got.Message != "" {
				t.Errorf("Message = %q, want empty", got.Message)
			}
		})
	}
}

// Issue #228: allow_open_access is off unless the file turns it on.
func TestLoadFrom_AllowOpenAccessValues(t *testing.T) {
	tests := []struct {
		name    string
		yaml    string
		want    bool
		wantErr bool
	}{
		{"key missing", "port: 3001", false, false},
		{"true", "allow_open_access: true", true, false},
		{"false", "allow_open_access: false", false, false},
		{"key without value", "allow_open_access:", false, false},
		{"not a boolean", "allow_open_access: sometimes", false, true},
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
			if cfg.Server.AllowOpenAccess != tt.want {
				t.Errorf("AllowOpenAccess = %v, want %v", cfg.Server.AllowOpenAccess, tt.want)
			}
		})
	}
}

// Issue #228: a new config.yaml lists the key, off.
func TestLoadFrom_NewFileListsAllowOpenAccessOff(t *testing.T) {
	dir := t.TempDir()
	cfg, err := LoadFrom(dir)
	if err != nil {
		t.Fatalf("LoadFrom: %v", err)
	}
	if cfg.Server.AllowOpenAccess {
		t.Error("AllowOpenAccess = true on a new file, want false")
	}
	if !strings.Contains(defaultYAML, "allow_open_access: false") {
		t.Error("defaultYAML does not list server.allow_open_access: false")
	}
}
