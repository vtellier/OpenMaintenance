package db

import (
	"bytes"
	"database/sql"
	"os"
	"os/exec"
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

// crashMidSaveEnv names the database a helper process crashes in.
const crashMidSaveEnv = "OM_TEST_CRASH_MID_SAVE_DB"

// Issue #249: a crash in the middle of a save leaves a hot journal. HasAccount
// opens the database read-only, so it must still read the account, rolling the
// interrupted save back, instead of failing with "attempt to write a readonly
// database" and keeping the server from starting.
func TestHasAccount_HotJournalAfterACrash(t *testing.T) {
	if path := os.Getenv(crashMidSaveEnv); path != "" {
		crashMidSave(path) // does not return
	}

	dir := t.TempDir()
	path := filepath.Join(dir, "maintenance.db")

	cmd := exec.Command(os.Args[0], "-test.run=^TestHasAccount_HotJournalAfterACrash$")
	cmd.Env = append(os.Environ(), crashMidSaveEnv+"="+path)
	out, err := cmd.CombinedOutput()
	if exitErr, ok := err.(*exec.ExitError); !ok || exitErr.ExitCode() != 1 {
		t.Fatalf("helper process: %v, want exit status 1\n%s", err, out)
	}
	if _, err := os.Stat(path + "-journal"); err != nil {
		t.Fatalf("no hot journal left by the crash: %v", err)
	}

	got, err := HasAccount(path)
	if err != nil {
		t.Fatalf("HasAccount: %v", err)
	}
	if !got {
		t.Errorf("HasAccount = false, want true")
	}
}

// crashMidSave creates a database with one account, then exits in the middle
// of a transaction that is big enough to have spilled pages to the file.
func crashMidSave(path string) {
	fail := func(err error) {
		println("helper:", err.Error())
		os.Exit(2)
	}
	database, err := InitDB(path, "test", BackupConfig{})
	if err != nil {
		fail(err)
	}
	database.SetMaxOpenConns(1) // the pragma and the transaction share a connection
	if _, _, err := AddAccount(database, "alice", true, time.Now()); err != nil {
		fail(err)
	}
	for _, stmt := range []string{
		`PRAGMA cache_size = 2`,
		`BEGIN`,
		`CREATE TABLE scratch (data BLOB)`,
	} {
		if _, err := database.Exec(stmt); err != nil {
			fail(err)
		}
	}
	for i := 0; i < 2000; i++ {
		if _, err := database.Exec(`INSERT INTO scratch VALUES (zeroblob(500))`); err != nil {
			fail(err)
		}
	}
	os.Exit(1) // the crash: no commit, no rollback
}
