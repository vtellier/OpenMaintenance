package config

import (
	"fmt"
	"net"
	"os"
	"path/filepath"
	"slices"
	"strconv"

	"github.com/vtellier/OpenMaintenance/internal/clientip"
	"github.com/vtellier/OpenMaintenance/internal/hostcheck"
	"gopkg.in/yaml.v3"
)

type Server struct {
	// Host is the address to listen on. "" (also 0.0.0.0 and ::) is every
	// interface. A new config.yaml sets 127.0.0.1; a file without the key
	// leaves it empty, as before (#227).
	Host string `yaml:"host"`
	Port int    `yaml:"port"`

	// TrustedProxies are IP addresses or CIDRs whose X-Forwarded-For and
	// X-Forwarded-Proto are believed. A missing key is loopback; [] trusts
	// nothing (#227).
	TrustedProxies []string `yaml:"trusted_proxies"`
	// TrustedProxySet is TrustedProxies, parsed.
	TrustedProxySet clientip.Trusted `yaml:"-"`

	// Hostnames are the names the instance answers to, besides IP addresses
	// and localhost (#227).
	Hostnames []string `yaml:"hostnames"`
	// CheckHost false serves every name. A missing key is true.
	CheckHost bool `yaml:"check_host"`
	// HostChecker is Hostnames, validated. It is used only when CheckHost is true.
	HostChecker *hostcheck.Checker `yaml:"-"`

	// AllowOpenAccess lets the server start with no account while it listens
	// on a reachable address, with a warning in the log. A missing key is
	// false (#228).
	AllowOpenAccess bool `yaml:"allow_open_access"`
}

// ListenAddress is the host:port the HTTP server listens on.
func (s Server) ListenAddress() string {
	return net.JoinHostPort(s.Host, strconv.Itoa(s.Port))
}

type Database struct {
	Path string `yaml:"path"`
}

type Backup struct {
	Enabled bool   `yaml:"enabled"`
	Path    string `yaml:"path"`
	Keep    int    `yaml:"keep"`
}

type Auth struct {
	AllowInsecureSignIn bool `yaml:"allow_insecure_sign_in"`
}

// MCP is the server for AI agents at /mcp (doc/mcp.md).
type MCP struct {
	// Enabled false turns /mcp off. A missing key is true.
	Enabled bool `yaml:"enabled"`
}

type Config struct {
	MCP      MCP      `yaml:"mcp"`
	Server   Server   `yaml:"server"`
	Database Database `yaml:"database"`
	Backup   Backup   `yaml:"backup"`
	Auth     Auth     `yaml:"auth"`
}

var defaults = Config{
	Server:   Server{Port: 3001, CheckHost: true},
	Database: Database{Path: "./maintenance.db"},
	Backup:   Backup{Enabled: true, Path: "./backups", Keep: 7},
	MCP:      MCP{Enabled: true},
}

const defaultYAML = `# OpenMaintenance configuration
# This file is auto-created with defaults if missing.

server:
  host: 127.0.0.1     # Address to listen on; "" for every interface
  port: 3001          # TCP port the HTTP server listens on
  trusted_proxies:    # Proxies whose X-Forwarded-For / -Proto are believed
    - 127.0.0.0/8
    - ::1
  hostnames: []       # Names the instance answers to, e.g. maintenance.example.com
  check_host: true    # Refuse requests for names not listed above
  allow_open_access: false  # Start with no account on a reachable address

database:
  path: ./maintenance.db  # Path to the SQLite file (relative to the binary or absolute)

backup:
  enabled: true         # Set to false to disable automatic backups
  path: ./backups       # Directory for backup files (relative to the binary or absolute)
  keep: 7               # Number of backups to retain (0 = unlimited)

auth:
  allow_insecure_sign_in: false  # Allow passwords and access tokens over plain HTTP from public addresses

mcp:
  enabled: true       # Let AI agents connect at /mcp with an access token
`

// Load reads config.yaml from the directory of the binary, creating it with
// the defaults when it is missing.
func Load() (*Config, error) {
	exe, err := os.Executable()
	if err != nil {
		return nil, fmt.Errorf("config: cannot determine executable path: %w", err)
	}
	return LoadFrom(filepath.Dir(exe))
}

// validateHost accepts an IP address, or "" for every interface.
func validateHost(host string) error {
	if host != "" && net.ParseIP(host) == nil {
		return fmt.Errorf("config: server.host %q is not an IP address (use \"\", 0.0.0.0 or :: for every interface; host names are not accepted)", host)
	}
	return nil
}

// applyDefaultProxies trusts loopback when server.trusted_proxies is missing.
// A key that is present trusts what it lists, nothing for [] or an empty
// value.
func applyDefaultProxies(data []byte, cfg *Config) error {
	var raw struct {
		Server struct {
			TrustedProxies yaml.Node `yaml:"trusted_proxies"`
		} `yaml:"server"`
	}
	if err := yaml.Unmarshal(data, &raw); err != nil {
		return fmt.Errorf("config: invalid config.yaml: %w", err)
	}
	if raw.Server.TrustedProxies.IsZero() {
		cfg.Server.TrustedProxies = slices.Clone(clientip.DefaultEntries)
	} else if cfg.Server.TrustedProxies == nil {
		cfg.Server.TrustedProxies = []string{}
	}
	return nil
}

// LoadFrom reads exeDir/config.yaml, creating it with the defaults when it
// is missing. Relative paths in it are resolved from exeDir.
func LoadFrom(exeDir string) (*Config, error) {
	cfgPath := filepath.Join(exeDir, "config.yaml")

	cfg := defaults
	if _, err := os.Stat(cfgPath); os.IsNotExist(err) {
		cfg.Server.Host = "127.0.0.1"
		cfg.Server.TrustedProxies = slices.Clone(clientip.DefaultEntries)
		if err := os.WriteFile(cfgPath, []byte(defaultYAML), 0644); err != nil {
			return nil, fmt.Errorf("config: cannot write default config.yaml: %w", err)
		}
	} else {
		data, err := os.ReadFile(cfgPath)
		if err != nil {
			return nil, fmt.Errorf("config: cannot read config.yaml: %w", err)
		}
		if err := yaml.Unmarshal(data, &cfg); err != nil {
			return nil, fmt.Errorf("config: invalid config.yaml: %w", err)
		}
		if err := validateHost(cfg.Server.Host); err != nil {
			return nil, err
		}
		if err := applyDefaultProxies(data, &cfg); err != nil {
			return nil, err
		}
		if cfg.Server.Port < 1 || cfg.Server.Port > 65535 {
			return nil, fmt.Errorf("config: server.port %d is not a valid port number", cfg.Server.Port)
		}
		if cfg.Database.Path == "" {
			return nil, fmt.Errorf("config: database.path must not be empty")
		}
	}

	proxies, err := clientip.ParseTrusted(cfg.Server.TrustedProxies)
	if err != nil {
		return nil, fmt.Errorf("config: server.trusted_proxies: %w", err)
	}
	cfg.Server.TrustedProxySet = proxies

	hostCheck, err := hostcheck.New(cfg.Server.Hostnames)
	if err != nil {
		return nil, fmt.Errorf("config: server.hostnames: %w", err)
	}
	cfg.Server.HostChecker = hostCheck

	if !filepath.IsAbs(cfg.Backup.Path) {
		cfg.Backup.Path = filepath.Join(exeDir, cfg.Backup.Path)
	}

	return &cfg, nil
}
