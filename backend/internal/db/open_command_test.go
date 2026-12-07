package db

import (
	"database/sql"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func archivesIn(t *testing.T, dir string) []string {
	t.Helper()
	backups, err := ListBackups(dir)
	if err != nil {
		t.Fatalf("ListBackups: %v", err)
	}
	var names []string
	for _, b := range backups {
		names = append(names, b.Name)
	}
	return names
}

// Issue #45: a server command opens the database as the server does, but
// takes the startup backup only when it migrates.
func TestOpenForCommand(t *testing.T) {
	tests := []struct {
		name        string
		setup       func(t *testing.T, path string) // leaves the database at path in some state
		wantBackup  bool
		wantVersion int
	}{
		{
			name:        "no database yet: created, nothing to back up",
			setup:       func(t *testing.T, path string) {},
			wantBackup:  false,
			wantVersion: CurrentSchemaVersion,
		},
		{
			name: "database at the current schema: no backup",
			setup: func(t *testing.T, path string) {
				openAtSchema(t, path, CurrentSchemaVersion).Close()
			},
			wantBackup:  false,
			wantVersion: CurrentSchemaVersion,
		},
		{
			name: "database one version behind: backed up, then migrated",
			setup: func(t *testing.T, path string) {
				openAtSchema(t, path, CurrentSchemaVersion-1).Close()
			},
			wantBackup:  true,
			wantVersion: CurrentSchemaVersion,
		},
		{
			name: "database from before schema versions: backed up, then migrated",
			setup: func(t *testing.T, path string) {
				old, err := sql.Open("sqlite3", path)
				if err != nil {
					t.Fatal(err)
				}
				for _, stmt := range schemaV1Tables {
					if _, err := old.Exec(stmt); err != nil {
						t.Fatal(err)
					}
				}
				old.Close()
			},
			wantBackup:  true,
			wantVersion: CurrentSchemaVersion,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dir := t.TempDir()
			path := filepath.Join(dir, "maintenance.db")
			backups := filepath.Join(dir, "backups")
			tt.setup(t, path)

			database, err := OpenForCommand(path, "test", BackupConfig{Enabled: true, Path: backups, Keep: 7})
			if err != nil {
				t.Fatalf("OpenForCommand: %v", err)
			}
			defer database.Close()

			if got := archivesIn(t, backups); (len(got) == 1) != tt.wantBackup || len(got) > 1 {
				t.Errorf("backups = %v, want a backup: %v", got, tt.wantBackup)
			}
			if v, _, err := readSchemaVersion(database); err != nil || v != tt.wantVersion {
				t.Errorf("schema_version = %d (%v), want %d", v, err, tt.wantVersion)
			}
		})
	}
}

// Issue #45: a server start backs up every time, as before.
func TestInitDB_StillBacksUpWhenNothingMigrates(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "maintenance.db")
	openAtSchema(t, path, CurrentSchemaVersion).Close()

	database, err := InitDB(path, "test", BackupConfig{Enabled: true, Path: filepath.Join(dir, "backups"), Keep: 7})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	database.Close()
	if got := archivesIn(t, filepath.Join(dir, "backups")); len(got) != 1 {
		t.Errorf("backups = %v, want 1", got)
	}
}

// Issue #45: a database newer than the binary is refused by a command too,
// and not backed up.
func TestOpenForCommand_RefusesFutureDatabase(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "maintenance.db")
	openAtSchema(t, path, CurrentSchemaVersion+1).Close()

	_, err := OpenForCommand(path, "test", BackupConfig{Enabled: true, Path: filepath.Join(dir, "backups"), Keep: 7})
	if err == nil || !strings.Contains(err.Error(), "newer than this binary") {
		t.Errorf("err = %v, want the future-database refusal", err)
	}
	if _, statErr := os.Stat(filepath.Join(dir, "backups")); statErr == nil {
		t.Errorf("a backup directory was created for a database that is refused")
	}
}
