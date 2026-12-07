package db

import (
	"bytes"
	"database/sql"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"
)

func dirNames(t *testing.T, dir string) []string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, e := range entries {
		names = append(names, e.Name())
	}
	return names
}

// Issue #228: HasAccount tells whether an account exists without writing: no
// file is created, no migration runs, the database file is left as it was.
func TestHasAccount_ReadsWithoutWriting(t *testing.T) {
	tests := []struct {
		name  string
		setup func(t *testing.T, path string) // leaves the database at path in some state
		want  bool
	}{
		{
			name:  "no database: none",
			setup: func(t *testing.T, path string) {},
			want:  false,
		},
		{
			name: "empty file: none",
			setup: func(t *testing.T, path string) {
				if err := os.WriteFile(path, nil, 0644); err != nil {
					t.Fatal(err)
				}
			},
			want: false,
		},
		{
			name: "schema 10, before accounts: none",
			setup: func(t *testing.T, path string) {
				openAtSchema(t, path, 10).Close()
			},
			want: false,
		},
		{
			name: "database from before the meta table: none",
			setup: func(t *testing.T, path string) {
				database, err := sql.Open("sqlite3", path)
				if err != nil {
					t.Fatal(err)
				}
				defer database.Close()
				if _, err := database.Exec(`CREATE TABLE equipments (id INTEGER PRIMARY KEY, name TEXT)`); err != nil {
					t.Fatal(err)
				}
			},
			want: false,
		},
		{
			name: "schema 11, no account: none",
			setup: func(t *testing.T, path string) {
				openAtSchema(t, path, 11).Close()
			},
			want: false,
		},
		{
			name: "current schema, no account: none",
			setup: func(t *testing.T, path string) {
				openAtSchema(t, path, CurrentSchemaVersion).Close()
			},
			want: false,
		},
		{
			name: "current schema, one account: yes",
			setup: func(t *testing.T, path string) {
				database := openAtSchema(t, path, CurrentSchemaVersion)
				defer database.Close()
				if _, _, err := AddAccount(database, "alice", true, time.Now()); err != nil {
					t.Fatal(err)
				}
			},
			want: true,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dir := t.TempDir()
			path := filepath.Join(dir, "maintenance.db")
			tt.setup(t, path)
			namesBefore := dirNames(t, dir)
			bytesBefore, _ := os.ReadFile(path)

			got, err := HasAccount(path)
			if err != nil {
				t.Fatalf("HasAccount: %v", err)
			}
			if got != tt.want {
				t.Errorf("HasAccount = %v, want %v", got, tt.want)
			}
			if names := dirNames(t, dir); !reflect.DeepEqual(names, namesBefore) {
				t.Errorf("files in the directory: %v, want %v (HasAccount wrote something)", names, namesBefore)
			}
			if bytesAfter, _ := os.ReadFile(path); !bytes.Equal(bytesAfter, bytesBefore) {
				t.Errorf("HasAccount changed the database file")
			}
		})
	}
}
