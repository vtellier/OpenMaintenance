package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeConfig(t *testing.T, dir, content string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, "config.yaml"), []byte(content), 0644); err != nil {
		t.Fatal(err)
	}
}

func TestLoadFromNewFileListensOnLoopback(t *testing.T) {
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

func TestLoadFromExistingFileWithoutHostListensOnEveryInterface(t *testing.T) {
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

func TestLoadFromHostValues(t *testing.T) {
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

func TestListenAddress(t *testing.T) {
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
