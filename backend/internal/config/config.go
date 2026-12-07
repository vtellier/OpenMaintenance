package config

import (
	"fmt"
	"os"
	"path/filepath"

	"gopkg.in/yaml.v3"
)

type Server struct {
	Port int `yaml:"port"`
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

type Config struct {
	Server   Server   `yaml:"server"`
	Database Database `yaml:"database"`
	Backup   Backup   `yaml:"backup"`
	Auth     Auth     `yaml:"auth"`
}

var defaults = Config{
	Server:   Server{Port: 3001},
	Database: Database{Path: "./maintenance.db"},
	Backup:   Backup{Enabled: true, Path: "./backups", Keep: 7},
}

const defaultYAML = `# OpenMaintenance configuration
# This file is auto-created with defaults if missing.

server:
  port: 3001          # TCP port the HTTP server listens on

database:
  path: ./maintenance.db  # Path to the SQLite file (relative to the binary or absolute)

backup:
  enabled: true         # Set to false to disable automatic backups
  path: ./backups       # Directory for backup files (relative to the binary or absolute)
  keep: 7               # Number of backups to retain (0 = unlimited)

auth:
  allow_insecure_sign_in: false  # Allow passwords over plain HTTP from public addresses
`

func Load() (*Config, error) {
	exe, err := os.Executable()
	if err != nil {
		return nil, fmt.Errorf("config: cannot determine executable path: %w", err)
	}
	exeDir := filepath.Dir(exe)
	cfgPath := filepath.Join(exeDir, "config.yaml")

	cfg := defaults
	if _, err := os.Stat(cfgPath); os.IsNotExist(err) {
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
		if cfg.Server.Port < 1 || cfg.Server.Port > 65535 {
			return nil, fmt.Errorf("config: server.port %d is not a valid port number", cfg.Server.Port)
		}
		if cfg.Database.Path == "" {
			return nil, fmt.Errorf("config: database.path must not be empty")
		}
	}

	if !filepath.IsAbs(cfg.Backup.Path) {
		cfg.Backup.Path = filepath.Join(exeDir, cfg.Backup.Path)
	}

	return &cfg, nil
}
