package db

import (
	"database/sql"
	"path/filepath"
	"testing"
	"time"
)

// Issue #390 slice 1: schema v22 adds nullable language and region to accounts
// (doc/accounts.md "Language and region"). Existing accounts keep both as
// NULL (Automatic).
func TestMigrateV21_LocaleFieldsAddedAndNullForExistingAccounts(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 21)
	now := time.Now()
	// Create an existing account at v21
	mustExec(t, old, `INSERT INTO accounts (username, password_hash, admin, created_at) VALUES ('alice', '', 1, ?)`, now)
	mustExec(t, old, `INSERT INTO accounts (username, password_hash, admin, created_at) VALUES ('bob', '', 0, ?)`, now)
	old.Close()

	database := migrateFromV12(t, path)

	if v, _, err := readSchemaVersion(database); err != nil || v != CurrentSchemaVersion {
		t.Fatalf("schema_version = %d (%v), want %d", v, err, CurrentSchemaVersion)
	}

	// Existing accounts have NULL language and region (Automatic)
	var language, region sql.NullString
	if err := database.QueryRow(`SELECT language, region FROM accounts WHERE username = 'alice'`).Scan(&language, &region); err != nil {
		t.Fatalf("read alice: %v", err)
	}
	if language.Valid {
		t.Errorf("alice.language = %q, want NULL (Automatic)", language.String)
	}
	if region.Valid {
		t.Errorf("alice.region = %q, want NULL (Automatic)", region.String)
	}

	if err := database.QueryRow(`SELECT language, region FROM accounts WHERE username = 'bob'`).Scan(&language, &region); err != nil {
		t.Fatalf("read bob: %v", err)
	}
	if language.Valid {
		t.Errorf("bob.language = %q, want NULL (Automatic)", language.String)
	}
	if region.Valid {
		t.Errorf("bob.region = %q, want NULL (Automatic)", region.String)
	}

	// The columns exist and can hold values
	mustExec(t, database, `UPDATE accounts SET language = 'fr', region = 'FR' WHERE username = 'alice'`)
	if err := database.QueryRow(`SELECT language, region FROM accounts WHERE username = 'alice'`).Scan(&language, &region); err != nil {
		t.Fatalf("read alice after update: %v", err)
	}
	if !language.Valid || language.String != "fr" {
		t.Errorf("alice.language = %q, want 'fr'", language.String)
	}
	if !region.Valid || region.String != "FR" {
		t.Errorf("alice.region = %q, want 'FR'", region.String)
	}
}
