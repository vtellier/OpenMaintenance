package db

import (
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

// openAtSchema creates a database at path built up to schema version v, as a
// binary of that version would have left it.
func openAtSchema(t *testing.T, path string, v int) *sql.DB {
	t.Helper()
	database, err := sql.Open("sqlite3", path)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	if err := ensureMetaTable(database); err != nil {
		t.Fatalf("meta table: %v", err)
	}
	if err := bootstrapSchemaVersion(database); err != nil {
		t.Fatalf("bootstrap: %v", err)
	}
	for _, m := range migrations {
		if m.Version > v {
			break
		}
		for _, stmt := range m.SQL {
			if _, err := database.Exec(stmt); err != nil {
				t.Fatalf("migration v%d: %v", m.Version, err)
			}
		}
	}
	if _, err := database.Exec(`UPDATE meta SET value = ? WHERE key = 'schema_version'`, v); err != nil {
		t.Fatalf("schema version: %v", err)
	}
	return database
}

// Issue #99: schema v8 adds expiry tasks; every task already stored becomes
// an interval task, with no current expiry date, and its interventions carry
// no expiry date.
func TestMigrateV7_ExistingTaskBecomesAnIntervalTask(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 7)
	// Rows as a v7 binary wrote them: an empty description, never NULL.
	now := time.Now()
	date := now.Add(-24 * time.Hour)
	if _, err := old.Exec(`INSERT INTO equipments (id, name, description, created_at, updated_at) VALUES (1, 'Sailboat', '', ?, ?)`, now, now); err != nil {
		t.Fatalf("seed equipment: %v", err)
	}
	if _, err := old.Exec(`INSERT INTO tasks (id, equipment_id, name, description, months_interval, created_at, updated_at) VALUES (1, 1, 'Hull inspection', '', 12, ?, ?)`, now, now); err != nil {
		t.Fatalf("seed task: %v", err)
	}
	if _, err := old.Exec(`INSERT INTO interventions (id, task_id, equipment_id, date, created_at, updated_at) VALUES (1, 1, 1, ?, ?, ?)`, date, now, now); err != nil {
		t.Fatalf("seed intervention: %v", err)
	}
	old.Close()

	database, err := InitDB(path, "test", BackupConfig{Enabled: false})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	defer database.Close()

	if v, _, err := readSchemaVersion(database); err != nil || v != CurrentSchemaVersion {
		t.Fatalf("schema_version = %d (%v), want %d", v, err, CurrentSchemaVersion)
	}
	task, err := GetTask(database, 1)
	if err != nil {
		t.Fatalf("GetTask: %v", err)
	}
	if task.Kind != models.KindInterval {
		t.Errorf("kind = %q, want %q", task.Kind, models.KindInterval)
	}
	if task.CurrentExpiryDate != nil {
		t.Errorf("current_expiry_date = %q, want none", *task.CurrentExpiryDate)
	}
	if task.MonthsInterval == nil || *task.MonthsInterval != 12 {
		t.Errorf("months_interval = %v, want 12", task.MonthsInterval)
	}
	inv, err := GetIntervention(database, 1)
	if err != nil {
		t.Fatalf("GetIntervention: %v", err)
	}
	if inv.ExpiryDate != nil {
		t.Errorf("expiry_date = %q, want none", *inv.ExpiryDate)
	}
}

// Issue #112: schema v9 adds groups; every equipment already stored belongs to
// no group, and there is no group yet.
func TestMigrateV8_ExistingEquipmentHasNoGroup(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 8)
	now := time.Now()
	if _, err := old.Exec(`INSERT INTO equipments (id, name, description, created_at, updated_at) VALUES (1, 'Port winch', '', ?, ?)`, now, now); err != nil {
		t.Fatalf("seed equipment: %v", err)
	}
	old.Close()

	database, err := InitDB(path, "test", BackupConfig{Enabled: false})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	defer database.Close()

	if v, _, err := readSchemaVersion(database); err != nil || v != CurrentSchemaVersion {
		t.Fatalf("schema_version = %d (%v), want %d", v, err, CurrentSchemaVersion)
	}
	eq, err := GetEquipment(database, 1)
	if err != nil {
		t.Fatalf("GetEquipment: %v", err)
	}
	if eq.GroupID != nil {
		t.Errorf("group_id = %d, want none", *eq.GroupID)
	}
	groups, err := ListGroups(database, eq.SpaceID)
	if err != nil {
		t.Fatalf("ListGroups: %v", err)
	}
	if len(groups) != 0 {
		t.Errorf("groups = %v, want none", groups)
	}
}

// Issue #45: schema v11 adds accounts, sessions and password links; a v10
// database migrates to it without touching the data it holds.
func TestMigrateV10_AddsAccountTables(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 10)
	now := time.Now()
	if _, err := old.Exec(`INSERT INTO equipments (id, name, description, created_at, updated_at) VALUES (1, 'Sailboat', '', ?, ?)`, now, now); err != nil {
		t.Fatalf("seed equipment: %v", err)
	}
	old.Close()

	database, err := InitDB(path, "test", BackupConfig{})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	defer database.Close()

	wantColumns := map[string][]string{
		"accounts": {"id", "username", "password_hash", "admin", "created_at", "last_seen_at", "language", "region"},
		// pending and wrong_codes came with schema v14 (#236).
		"sessions":       {"id", "account_id", "token_hash", "created_at", "last_used_at", "expires_at", "pending", "wrong_codes"},
		"password_links": {"id", "account_id", "token_hash", "created_at", "expires_at"},
	}
	for table, want := range wantColumns {
		rows, err := database.Query(`SELECT name FROM pragma_table_info(?) ORDER BY cid`, table)
		if err != nil {
			t.Fatalf("table_info %s: %v", table, err)
		}
		var got []string
		for rows.Next() {
			var name string
			if err := rows.Scan(&name); err != nil {
				t.Fatalf("scan: %v", err)
			}
			got = append(got, name)
		}
		rows.Close()
		if strings.Join(got, ",") != strings.Join(want, ",") {
			t.Errorf("%s columns = %v, want %v", table, got, want)
		}
	}

	var name string
	if err := database.QueryRow(`SELECT name FROM equipments WHERE id = 1`).Scan(&name); err != nil || name != "Sailboat" {
		t.Errorf("existing equipment lost: name=%q err=%v", name, err)
	}
}

// Issue #45: a username is unique whatever its case.
func TestAccountsTable_UsernameIsUniqueWhateverTheCase(t *testing.T) {
	database, err := InitDB(filepath.Join(t.TempDir(), "maintenance.db"), "test", BackupConfig{})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	defer database.Close()

	if _, err := database.Exec(`INSERT INTO accounts (username) VALUES ('alice')`); err != nil {
		t.Fatalf("first insert: %v", err)
	}
	if _, err := database.Exec(`INSERT INTO accounts (username) VALUES ('Alice')`); err == nil {
		t.Errorf("inserting 'Alice' next to 'alice' succeeded, want a unique violation")
	}
}

// Issue #226: schema v12 adds the invites table and accounts.last_seen_at; a
// v11 database migrates to it, its accounts keep an empty last seen.
func TestMigrateV11_AddsInvitesAndLastSeen(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 11)
	if _, err := old.Exec(`INSERT INTO accounts (username, admin) VALUES ('alice', 1)`); err != nil {
		t.Fatalf("seed account: %v", err)
	}
	old.Close()

	database, err := InitDB(path, "test", BackupConfig{})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	defer database.Close()

	rows, err := database.Query(`SELECT name FROM pragma_table_info('invites') ORDER BY cid`)
	if err != nil {
		t.Fatalf("table_info invites: %v", err)
	}
	var got []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			t.Fatalf("scan: %v", err)
		}
		got = append(got, name)
	}
	rows.Close()
	// space_id came with schema v13 (#233).
	want := []string{"id", "token_hash", "created_by", "created_at", "expires_at", "space_id"}
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Errorf("invites columns = %v, want %v", got, want)
	}

	var lastSeen sql.NullTime
	if err := database.QueryRow(`SELECT last_seen_at FROM accounts WHERE username = 'alice'`).Scan(&lastSeen); err != nil {
		t.Fatalf("read last_seen_at: %v", err)
	}
	if lastSeen.Valid {
		t.Errorf("last_seen_at of an existing account = %v, want NULL", lastSeen.Time)
	}
}

// Issue #236: schema v14 adds the second factor's tables and the pending
// session columns; a v13 database migrates to it, and its sessions are
// ordinary ones (pending 0, wrong_codes 0).
func TestMigrateV13_AddsSecondFactorTables(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 13)
	now := time.Now()
	if _, err := old.Exec(`INSERT INTO accounts (username, admin) VALUES ('alice', 1)`); err != nil {
		t.Fatalf("seed account: %v", err)
	}
	if _, err := old.Exec(`INSERT INTO sessions (account_id, token_hash, created_at, last_used_at, expires_at)
		VALUES (1, 'hash', ?, ?, ?)`, now, now, now.Add(time.Hour)); err != nil {
		t.Fatalf("seed session: %v", err)
	}
	old.Close()

	database, err := InitDB(path, "test", BackupConfig{})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	defer database.Close()

	wantColumns := map[string][]string{
		"second_factors": {"account_id", "secret", "last_step", "created_at", "confirmed_at"},
		"recovery_codes": {"id", "account_id", "code_hash"},
		"sessions":       {"id", "account_id", "token_hash", "created_at", "last_used_at", "expires_at", "pending", "wrong_codes"},
	}
	for table, want := range wantColumns {
		rows, err := database.Query(`SELECT name FROM pragma_table_info(?) ORDER BY cid`, table)
		if err != nil {
			t.Fatalf("table_info %s: %v", table, err)
		}
		var got []string
		for rows.Next() {
			var name string
			if err := rows.Scan(&name); err != nil {
				t.Fatalf("scan: %v", err)
			}
			got = append(got, name)
		}
		rows.Close()
		if strings.Join(got, ",") != strings.Join(want, ",") {
			t.Errorf("%s columns = %v, want %v", table, got, want)
		}
	}

	var pending, wrongCodes int
	if err := database.QueryRow(`SELECT pending, wrong_codes FROM sessions WHERE token_hash = 'hash'`).Scan(&pending, &wrongCodes); err != nil {
		t.Fatalf("read session: %v", err)
	}
	if pending != 0 || wrongCodes != 0 {
		t.Errorf("an existing session has pending=%d wrong_codes=%d, want 0 and 0", pending, wrongCodes)
	}

	// One row per account: the account_id is unique.
	if _, err := database.Exec(`INSERT INTO second_factors (account_id, secret, created_at) VALUES (1, X'00', ?)`, now); err != nil {
		t.Fatalf("insert second factor: %v", err)
	}
	if _, err := database.Exec(`INSERT INTO second_factors (account_id, secret, created_at) VALUES (1, X'01', ?)`, now); err == nil {
		t.Error("a second second factor for one account was accepted")
	}
}
