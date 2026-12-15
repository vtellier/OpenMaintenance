package db

import (
	"database/sql"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

func mustExec(t *testing.T, database *sql.DB, query string, args ...any) {
	t.Helper()
	if _, err := database.Exec(query, args...); err != nil {
		t.Fatalf("%s: %v", query, err)
	}
}

// migrateFromV12 reopens the database at path with the current binary.
func migrateFromV12(t *testing.T, path string) *sql.DB {
	t.Helper()
	database, err := InitDB(path, "test", BackupConfig{})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	t.Cleanup(func() { database.Close() })
	return database
}

func spaceIDOf(t *testing.T, database *sql.DB, table string, id int) int {
	t.Helper()
	return countRows(t, database, `SELECT space_id FROM `+table+` WHERE id = ?`, id)
}

func roleOf(t *testing.T, database *sql.DB, username string) string {
	t.Helper()
	var role string
	err := database.QueryRow(`SELECT m.role FROM memberships m JOIN accounts a ON a.id = m.account_id WHERE a.username = ?`, username).Scan(&role)
	if err == sql.ErrNoRows {
		return ""
	}
	if err != nil {
		t.Fatalf("role of %s: %v", username, err)
	}
	return role
}

// Issue #233: schema v13 puts all the existing data in one space, "My space".
func TestMigrateV12_AllDataGoesInOneSpace(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 12)
	now := time.Now()
	mustExec(t, old, `INSERT INTO groups (id, name, created_at, updated_at) VALUES (1, 'Winches', ?, ?)`, now, now)
	mustExec(t, old, `INSERT INTO equipments (id, name, description, group_id, created_at, updated_at) VALUES (1, 'Sailboat', '', 1, ?, ?), (2, 'Car', '', NULL, ?, ?)`, now, now, now, now)
	mustExec(t, old, `INSERT INTO tasks (id, equipment_id, name, description, created_at, updated_at) VALUES (1, 1, 'Hull', '', ?, ?)`, now, now)
	old.Close()

	database := migrateFromV12(t, path)

	// The v13 migration ran (a later one, v14, may have run on top).
	if v, _, err := readSchemaVersion(database); err != nil || v < 13 {
		t.Fatalf("schema_version = %d (%v), want at least 13", v, err)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM spaces`); n != 1 {
		t.Fatalf("spaces = %d, want 1", n)
	}
	var slug, name string
	if err := database.QueryRow(`SELECT slug, name FROM spaces`).Scan(&slug, &name); err != nil {
		t.Fatalf("read space: %v", err)
	}
	if slug != "my-space" || name != "My space" {
		t.Errorf("space = %q %q, want my-space, My space", slug, name)
	}
	spaceID := countRows(t, database, `SELECT id FROM spaces`)
	for _, c := range []struct {
		table string
		id    int
	}{{"equipments", 1}, {"equipments", 2}, {"groups", 1}} {
		if got := spaceIDOf(t, database, c.table, c.id); got != spaceID {
			t.Errorf("%s %d: space_id = %d, want %d", c.table, c.id, got, spaceID)
		}
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM tasks`); n != 1 {
		t.Errorf("tasks = %d, want the one kept", n)
	}
}

// Issue #233: the slug is unique, and equipments and groups are indexed by space.
func TestSpacesSchema_SlugIsUniqueAndSpaceColumnsAreIndexed(t *testing.T) {
	database := openTestDB(t)

	if _, err := database.Exec(`INSERT INTO spaces (slug, name) VALUES ('my-space', 'Other')`); err == nil {
		t.Errorf("a second space with slug my-space was accepted, want a unique violation")
	}
	for _, table := range []string{"equipments", "groups"} {
		n := countRows(t, database, `SELECT COUNT(*) FROM pragma_index_list(?) il JOIN pragma_index_info(il.name) ii WHERE ii.name = 'space_id'`, table)
		if n == 0 {
			t.Errorf("%s.space_id is not indexed", table)
		}
	}
	var cols int
	for _, table := range []string{"equipments", "groups", "invites"} {
		cols += countRows(t, database, `SELECT COUNT(*) FROM pragma_table_info(?) WHERE name = 'space_id'`, table)
	}
	if cols != 3 {
		t.Errorf("tables with a space_id column = %d, want 3", cols)
	}
}

// Issue #233: a space has one membership per account.
func TestSpacesSchema_OneMembershipPerSpaceAndAccount(t *testing.T) {
	database := openTestDB(t)
	mustExec(t, database, `INSERT INTO memberships (space_id, account_id, role) VALUES (1, 7, 'owner')`)
	if _, err := database.Exec(`INSERT INTO memberships (space_id, account_id, role) VALUES (1, 7, 'member')`); err == nil {
		t.Errorf("a second membership of the same account in the same space was accepted")
	}
}

// Issue #233: every admin becomes an owner of the space, every other account a member.
func TestMigrateV12_AdminsOwnAndOthersAreMembers(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 12)
	mustExec(t, old, `INSERT INTO accounts (username, admin) VALUES ('alice', 1), ('bob', 0), ('carol', 1)`)
	old.Close()

	database := migrateFromV12(t, path)

	for user, want := range map[string]string{"alice": "owner", "bob": "member", "carol": "owner"} {
		if got := roleOf(t, database, user); got != want {
			t.Errorf("role of %s = %q, want %q", user, got, want)
		}
	}
}

// Issue #233: an open instance has no account, so the space has no member; the
// first account created becomes its owner.
func TestMigrateV12_OpenInstanceSpaceHasNoMemberUntilAnAccountIsCreated(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 12)
	now := time.Now()
	mustExec(t, old, `INSERT INTO equipments (id, name, description, created_at, updated_at) VALUES (1, 'Sailboat', '', ?, ?)`, now, now)
	old.Close()

	database := migrateFromV12(t, path)

	if n := countRows(t, database, `SELECT COUNT(*) FROM memberships`); n != 0 {
		t.Fatalf("memberships = %d, want none", n)
	}
	if _, _, err := AddAccount(database, "alice", false, time.Now()); err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	if got := roleOf(t, database, "alice"); got != "owner" {
		t.Errorf("role of the first account = %q, want owner", got)
	}
}

// Issue #233: the pending invites of v2.0.0 give access to the space.
func TestMigrateV12_PendingInvitesPointAtTheSpace(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 12)
	now := time.Now().UTC()
	mustExec(t, old, `INSERT INTO accounts (id, username, admin) VALUES (1, 'alice', 1)`)
	mustExec(t, old, `INSERT INTO invites (id, token_hash, created_by, created_at, expires_at) VALUES (1, 'h1', 1, ?, ?), (2, 'h2', 1, ?, ?)`, now, now.Add(time.Hour), now, now.Add(2*time.Hour))
	old.Close()

	database := migrateFromV12(t, path)

	spaceID := countRows(t, database, `SELECT id FROM spaces`)
	for _, id := range []int{1, 2} {
		if got := countRows(t, database, `SELECT space_id FROM invites WHERE id = ?`, id); got != spaceID {
			t.Errorf("invite %d: space_id = %d, want %d", id, got, spaceID)
		}
	}
}

// Issue #233: an invite into a space works only while its creator is an owner.
// The invites whose creator was removed (a dangling id or NULL) or is no
// longer an admin could never work, so the migration deletes them.
func TestMigrateV12_DeletesInvitesWhoseCreatorIsNoLongerAnAdmin(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 12)
	now := time.Now().UTC()
	mustExec(t, old, `INSERT INTO accounts (id, username, admin) VALUES (1, 'alice', 1), (2, 'bob', 0)`)
	mustExec(t, old, `INSERT INTO invites (id, token_hash, created_by, created_at, expires_at) VALUES
		(1, 'h1', 1, ?, ?), (2, 'h2', 2, ?, ?), (3, 'h3', 3, ?, ?), (4, 'h4', NULL, ?, ?)`,
		now, now.Add(time.Hour), now, now.Add(time.Hour), now, now.Add(time.Hour), now, now.Add(time.Hour))
	old.Close()

	database := migrateFromV12(t, path)

	rows, err := database.Query(`SELECT id FROM invites ORDER BY id`)
	if err != nil {
		t.Fatalf("read invites: %v", err)
	}
	defer rows.Close()
	var ids []int
	for rows.Next() {
		var id int
		if err := rows.Scan(&id); err != nil {
			t.Fatalf("scan: %v", err)
		}
		ids = append(ids, id)
	}
	if len(ids) != 1 || ids[0] != 1 {
		t.Fatalf("invites left = %v, want [1]", ids)
	}
	spaceID := countRows(t, database, `SELECT id FROM spaces`)
	if got := countRows(t, database, `SELECT space_id FROM invites WHERE id = 1`); got != spaceID {
		t.Errorf("invite 1: space_id = %d, want %d", got, spaceID)
	}
}

// Issue #233: the document rows of an equipment that no longer exists belong
// to no space, so no route reaches them: the migration deletes them, and keeps
// the rows of the equipments that exist.
func TestMigrateV12_DeletesDocumentRowsOfMissingEquipments(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 12)
	now := time.Now()
	mustExec(t, old, `INSERT INTO equipments (id, name, description, created_at, updated_at) VALUES (1, 'Sailboat', '', ?, ?)`, now, now)
	mustExec(t, old, `INSERT INTO equipment_files (equipment_id, file_path, original_name) VALUES
		(1, 'files/kept.pdf', 'kept.pdf'), (99, 'files/orphan.pdf', 'orphan.pdf')`)
	old.Close()
	// The kept document's file is on disk: the startup check refuses a
	// database none of whose files exist.
	if err := os.MkdirAll(filepath.Join(filepath.Dir(path), "files"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(filepath.Dir(path), "files", "kept.pdf"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}

	database := migrateFromV12(t, path)

	if n := countRows(t, database, `SELECT COUNT(*) FROM equipment_files WHERE equipment_id = 99`); n != 0 {
		t.Errorf("document rows of the missing equipment = %d, want 0", n)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM equipment_files WHERE equipment_id = 1`); n != 1 {
		t.Errorf("document rows of the existing equipment = %d, want 1", n)
	}
}

// Issue #233: an intervention saved before schema 3 has no equipment_id; it
// gets its task's. Rows that reach no equipment are deleted, with their photo rows.
func TestMigrateV12_BackfillsInterventionsAndDeletesDanglingRows(t *testing.T) {
	path := filepath.Join(t.TempDir(), "maintenance.db")
	old := openAtSchema(t, path, 12)
	now := time.Now()
	mustExec(t, old, `INSERT INTO equipments (id, name, description, created_at, updated_at) VALUES (1, 'Sailboat', '', ?, ?)`, now, now)
	mustExec(t, old, `INSERT INTO tasks (id, equipment_id, name, description, created_at, updated_at) VALUES
		(1, 1, 'Hull', '', ?, ?),
		(2, 99, 'Orphan task', '', ?, ?)`, now, now, now, now)
	mustExec(t, old, `INSERT INTO interventions (id, task_id, equipment_id, date, created_at, updated_at) VALUES
		(1, 1, NULL, ?, ?, ?),
		(2, 1, 1, ?, ?, ?),
		(3, 2, NULL, ?, ?, ?),
		(4, NULL, NULL, ?, ?, ?),
		(5, 1, 99, ?, ?, ?),
		(6, NULL, 1, ?, ?, ?)`,
		now, now, now, now, now, now, now, now, now, now, now, now, now, now, now, now, now, now)
	mustExec(t, old, `INSERT INTO intervention_files (intervention_id, file_path, original_name) VALUES
		(1, 'files/p1.jpg', 'p1.jpg'), (3, 'files/p3.jpg', 'p3.jpg'), (4, 'files/p4.jpg', 'p4.jpg')`)
	old.Close()
	// Only the kept photo's file is on disk: the startup check refuses a
	// database none of whose files exist.
	if err := os.MkdirAll(filepath.Join(filepath.Dir(path), "files"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(filepath.Dir(path), "files", "p1.jpg"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}

	database := migrateFromV12(t, path)

	equipmentOf := func(id int) *int {
		inv, err := GetIntervention(database, id)
		if err == sql.ErrNoRows {
			return nil
		}
		if err != nil {
			t.Fatalf("GetIntervention(%d): %v", id, err)
		}
		return inv.EquipmentID
	}
	for _, id := range []int{1, 2, 5, 6} {
		got := equipmentOf(id)
		if got == nil || *got != 1 {
			t.Errorf("intervention %d: equipment_id = %v, want 1", id, got)
		}
	}
	for _, id := range []int{3, 4} {
		if _, err := GetIntervention(database, id); err != sql.ErrNoRows {
			t.Errorf("intervention %d reaches no equipment: err = %v, want it deleted", id, err)
		}
	}
	if _, err := GetTask(database, 2); err != sql.ErrNoRows {
		t.Errorf("task 2 reaches no equipment: err = %v, want it deleted", err)
	}
	if _, err := GetTask(database, 1); err != nil {
		t.Errorf("task 1 was kept: %v", err)
	}
	var paths []string
	rows, err := database.Query(`SELECT file_path FROM intervention_files ORDER BY file_path`)
	if err != nil {
		t.Fatalf("photos: %v", err)
	}
	for rows.Next() {
		var p string
		rows.Scan(&p)
		paths = append(paths, p)
	}
	rows.Close()
	if len(paths) != 1 || paths[0] != "files/p1.jpg" {
		t.Errorf("photo rows = %v, want only files/p1.jpg", paths)
	}
}

// Issue #233: a new database starts with the one space, empty and with no member.
func TestNewDatabase_StartsWithOneEmptySpace(t *testing.T) {
	database := openTestDB(t)

	if v, _, err := readSchemaVersion(database); err != nil || v != CurrentSchemaVersion {
		t.Fatalf("schema_version = %d (%v)", v, err)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM spaces WHERE slug = 'my-space' AND name = 'My space'`); n != 1 {
		t.Errorf("spaces named My space = %d, want 1", n)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM spaces`); n != 1 {
		t.Errorf("spaces = %d, want 1", n)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM memberships`); n != 0 {
		t.Errorf("memberships = %d, want none", n)
	}
}

// Issue #233: an equipment and a group are created in the space they are given.
func TestCreateEquipmentAndGroup_GoInTheGivenSpace(t *testing.T) {
	database := openTestDB(t)
	other, err := CreateSpace(database, 0, "Other", time.Now())
	if err != nil {
		t.Fatalf("CreateSpace: %v", err)
	}

	eq := &models.Equipment{Name: "Sailboat"}
	if err := CreateEquipment(database, other.Space, eq); err != nil {
		t.Fatalf("CreateEquipment: %v", err)
	}
	g := &models.Group{Name: "Winches"}
	if err := CreateGroup(database, other.Space, g); err != nil {
		t.Fatalf("CreateGroup: %v", err)
	}

	if got := spaceIDOf(t, database, "equipments", eq.ID); int64(got) != other.ID {
		t.Errorf("equipment space_id = %d, want %d", got, other.ID)
	}
	if got := spaceIDOf(t, database, "groups", g.ID); int64(got) != other.ID {
		t.Errorf("group space_id = %d, want %d", got, other.ID)
	}
	if got, err := GetEquipment(database, eq.ID); err != nil || got.Space != "other" {
		t.Errorf("GetEquipment = %+v (%v), want space other", got, err)
	}
}

// Issue #233: creating an account makes it the owner of every space with no
// owner, however it is created. A space that has an owner keeps it alone.
func TestCreatingAnAccount_OwnsTheSpacesWithNoOwner(t *testing.T) {
	database := openTestDB(t)
	now := time.Now()

	if _, _, err := AddAccount(database, "alice", false, now); err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	if got := roleOf(t, database, "alice"); got != "owner" {
		t.Errorf("alice = %q, want owner", got)
	}
	if _, _, err := AddAccount(database, "bob", true, now); err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	if got := roleOf(t, database, "bob"); got != "" {
		t.Errorf("bob (an admin, second account) = %q, want no membership", got)
	}

	// Another ownerless space, as a later schema or a deleted owner could leave.
	mustExec(t, database, `INSERT INTO spaces (slug, name) VALUES ('second', 'Second')`)
	inviteID := int64(1)
	mustExec(t, database, `INSERT INTO invites (id, token_hash, created_by, expires_at) VALUES (1, 'h', 1, ?)`, now.Add(time.Hour).UTC())
	if _, _, err := UseInvite(database, inviteID, "carol", "hash", 0, now); err != nil {
		t.Fatalf("UseInvite: %v", err)
	}
	var carol, aliceInSecond int
	carol = countRows(t, database, `SELECT COUNT(*) FROM memberships m JOIN accounts a ON a.id = m.account_id JOIN spaces s ON s.id = m.space_id WHERE a.username = 'carol' AND s.slug = 'second' AND m.role = 'owner'`)
	aliceInSecond = countRows(t, database, `SELECT COUNT(*) FROM memberships m JOIN spaces s ON s.id = m.space_id WHERE s.slug = 'my-space' AND m.role = 'owner'`)
	if carol != 1 {
		t.Errorf("an account created by an invite did not become the owner of the ownerless space")
	}
	if aliceInSecond != 1 {
		t.Errorf("owners of my-space = %d, want only alice", aliceInSecond)
	}
}

// Issue #233: removing an account ends its memberships (foreign keys are not enforced).
func TestDeleteAccount_EndsItsMemberships(t *testing.T) {
	database := openTestDB(t)
	now := time.Now()
	if _, _, err := AddAccount(database, "alice", true, now); err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	if _, _, err := AddAccount(database, "bob", true, now); err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	mustExec(t, database, `INSERT INTO memberships (space_id, account_id, role) SELECT 1, id, 'member' FROM accounts WHERE username = 'bob'`)

	if err := DeleteAccount(database, "bob"); err != nil {
		t.Fatalf("DeleteAccount: %v", err)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM memberships`); n != 1 {
		t.Errorf("memberships = %d, want only alice's", n)
	}
}
