package db

import (
	"database/sql"
	"fmt"
)

// accountsSchemaVersion is the schema version that added the accounts table.
const accountsSchemaVersion = 11

// invitesSchemaVersion is the schema version that added invites and
// accounts.last_seen_at.
const invitesSchemaVersion = 12

// spacesSchemaVersion is the schema version that added spaces and memberships.
const spacesSchemaVersion = 13

// plainDatesSchemaVersion is the schema version that stored an intervention's
// date as a plain YYYY-MM-DD date.
const plainDatesSchemaVersion = 14

// taskPhotosSchemaVersion is the schema version that added the photos of a
// task (task_files).
const taskPhotosSchemaVersion = 15

// secondFactorSchemaVersion is the schema version that added the second
// factor (#236, doc/accounts.md "Second factor").
const secondFactorSchemaVersion = 16

// meterStartSchemaVersion is the schema version that added hour-meter
// replacements (#118, interventions.meter_start).
const meterStartSchemaVersion = 17

// redesignSchemaVersion is the schema version of the v3.0.0 redesign
// (#315, doc/data-model.md "Upgrade (schema 18)"): the set-aside columns of
// a task, the drawing of a space and the photo of an equipment.
const redesignSchemaVersion = 18

// uploadKeySchemaVersion is the schema version that added the upload key of
// an intervention photo (#363, doc/file-storage.md): a random key the browser
// makes when the photo is chosen, so Log work's Try again tells a photo
// already sent from a new one by the key, not by downloading the bytes.
const uploadKeySchemaVersion = 19

// severalPhotosSchemaVersion is the schema version that let an equipment have
// several photos of its own, one of them the main one or none (#365).
const severalPhotosSchemaVersion = 20

// accessTokensSchemaVersion is the schema version that added the access
// tokens of AI agents (#370).
const accessTokensSchemaVersion = 21

// localeSchemaVersion is the schema version that added language and region
// to accounts (#385, #390, doc/accounts.md "Language and region").
const localeSchemaVersion = 22

// CurrentSchemaVersion is the schema version the running binary expects.
// Bump this and append to `migrations` whenever a schema change is added.
const CurrentSchemaVersion = localeSchemaVersion

type migration struct {
	Version int
	SQL     []string
}

// Numbered migrations applied in order. Version 1 is the bootstrap schema;
// real migrations start at 2.
var migrations = []migration{
	{
		Version: 2,
		SQL:     []string{"ALTER TABLE interventions ADD COLUMN performed_by TEXT"},
	},
	{
		Version: 3,
		// SQLite does not support DROP NOT NULL, so we recreate the table.
		// task_id becomes nullable; equipment_id and exceptional_label are added.
		SQL: []string{
			`CREATE TABLE interventions_new (
				id INTEGER PRIMARY KEY AUTOINCREMENT,
				task_id INTEGER,
				equipment_id INTEGER,
				exceptional_label TEXT,
				date TIMESTAMP NOT NULL,
				location TEXT,
				performed_by TEXT,
				comments TEXT,
				hours_at REAL,
				created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
				updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
				FOREIGN KEY (task_id) REFERENCES tasks(id),
				FOREIGN KEY (equipment_id) REFERENCES equipments(id)
			)`,
			`INSERT INTO interventions_new
				SELECT id, task_id, NULL, NULL, date, location, performed_by, comments, hours_at, created_at, updated_at
				FROM interventions`,
			// The intervention_files rows survive this drop only because
			// foreign keys are off on this connection (the go-sqlite3 default,
			// as in migration 3). Turning enforcement on would need the rows
			// saved and restored around the rebuild.
			`DROP TABLE interventions`,
			`ALTER TABLE interventions_new RENAME TO interventions`,
		},
	},
	{
		Version: 4,
		SQL:     []string{"ALTER TABLE equipments ADD COLUMN commissioned_at TEXT"},
	},
	{
		Version: 5,
		SQL: []string{
			`CREATE TABLE equipment_files (
				equipment_id INTEGER NOT NULL,
				file_path TEXT PRIMARY KEY,
				original_name TEXT NOT NULL,
				uploaded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
				FOREIGN KEY (equipment_id) REFERENCES equipments(id)
			)`,
		},
	},
	{
		Version: 6,
		SQL: []string{
			`CREATE TABLE intervention_files (
				intervention_id INTEGER NOT NULL,
				file_path TEXT PRIMARY KEY,
				original_name TEXT NOT NULL,
				uploaded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
				FOREIGN KEY (intervention_id) REFERENCES interventions(id)
			)`,
		},
	},
	{
		Version: 7,
		// Equipment visual identity: an emoji icon defaulting to 🔧, shown
		// wherever an equipment is referenced.
		SQL: []string{
			`ALTER TABLE equipments ADD COLUMN icon TEXT NOT NULL DEFAULT '🔧'`,
		},
	},
	{
		Version: 8,
		// Expiry tasks (#99): a task kind fixed at creation (existing tasks
		// are interval tasks), the task's current expiry date and the expiry
		// date of the part an intervention fits, both YYYY-MM-DD text.
		SQL: []string{
			`ALTER TABLE tasks ADD COLUMN kind TEXT NOT NULL DEFAULT 'interval'`,
			`ALTER TABLE tasks ADD COLUMN current_expiry_date TEXT`,
			`ALTER TABLE interventions ADD COLUMN expiry_date TEXT`,
		},
	},
	{
		Version: 9,
		// Groups (#112): named sets of equipments that organise the
		// Equipments list. An equipment belongs to at most one group; existing
		// equipments belong to none.
		SQL: []string{
			`CREATE TABLE groups (
				id INTEGER PRIMARY KEY AUTOINCREMENT,
				name TEXT NOT NULL,
				icon TEXT NOT NULL DEFAULT '🗂️',
				created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
				updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
			)`,
			`ALTER TABLE equipments ADD COLUMN group_id INTEGER REFERENCES groups(id)`,
		},
	},
	{
		Version: 10,
		// Decommissioned equipment (#113): the YYYY-MM-DD date an equipment
		// left service. Existing equipments are in service (NULL).
		SQL: []string{
			`ALTER TABLE equipments ADD COLUMN decommissioned_at TEXT`,
		},
	},
	{
		Version: accountsSchemaVersion,
		// Accounts and sign-in (#45, doc/accounts.md). Foreign keys are
		// declared but not enforced: the code removes an account's sessions
		// and links together with the account. Only hashes are stored, never
		// a password or a token in clear.
		SQL: []string{
			`CREATE TABLE accounts (
				id INTEGER PRIMARY KEY AUTOINCREMENT,
				username TEXT NOT NULL COLLATE NOCASE UNIQUE,
				password_hash TEXT NOT NULL DEFAULT '',
				admin INTEGER NOT NULL DEFAULT 0,
				created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
			)`,
			`CREATE TABLE sessions (
				id INTEGER PRIMARY KEY AUTOINCREMENT,
				account_id INTEGER NOT NULL,
				token_hash TEXT NOT NULL UNIQUE,
				created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
				last_used_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
				expires_at TIMESTAMP NOT NULL,
				FOREIGN KEY (account_id) REFERENCES accounts(id)
			)`,
			`CREATE TABLE password_links (
				id INTEGER PRIMARY KEY AUTOINCREMENT,
				account_id INTEGER NOT NULL,
				token_hash TEXT NOT NULL UNIQUE,
				created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
				expires_at TIMESTAMP NOT NULL,
				FOREIGN KEY (account_id) REFERENCES accounts(id)
			)`,
		},
	},
	{
		Version: invitesSchemaVersion,
		// Admins and invites (#226, doc/accounts.md). last_seen_at is empty
		// until the account first signs in; sessions cannot hold it, as they
		// are deleted at sign-out. created_by is an account id; foreign keys
		// are not enforced, and an invite outlives its creator.
		SQL: []string{
			`ALTER TABLE accounts ADD COLUMN last_seen_at TIMESTAMP`,
			`CREATE TABLE invites (
				id INTEGER PRIMARY KEY AUTOINCREMENT,
				token_hash TEXT NOT NULL UNIQUE,
				created_by INTEGER,
				created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
				expires_at TIMESTAMP NOT NULL,
				FOREIGN KEY (created_by) REFERENCES accounts(id)
			)`,
		},
	},
	{
		Version: spacesSchemaVersion,
		// Shared spaces (#233, doc/spaces.md "Upgrade (schema 13)"). All the
		// existing data goes in one space, "My space". Only equipments and
		// groups carry a space_id; a task's and an intervention's space is
		// its equipment's, so the interventions saved before schema 3 get
		// their equipment_id, and the rows that reach no equipment go. Foreign
		// keys are not enforced: the code deletes a space's rows with it.
		// space_id is NOT NULL with a default of 0, which is no space: SQLite
		// cannot add a NOT NULL column without one.
		SQL: []string{
			`CREATE TABLE spaces (
				id INTEGER PRIMARY KEY AUTOINCREMENT,
				slug TEXT NOT NULL UNIQUE,
				name TEXT NOT NULL,
				created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
				updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
			)`,
			`CREATE TABLE memberships (
				space_id INTEGER NOT NULL,
				account_id INTEGER NOT NULL,
				role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
				created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
				PRIMARY KEY (space_id, account_id),
				FOREIGN KEY (space_id) REFERENCES spaces(id),
				FOREIGN KEY (account_id) REFERENCES accounts(id)
			)`,
			`CREATE INDEX idx_memberships_account_id ON memberships(account_id)`,
			`INSERT INTO spaces (slug, name) VALUES ('my-space', 'My space')`,

			`ALTER TABLE equipments ADD COLUMN space_id INTEGER NOT NULL DEFAULT 0`,
			`ALTER TABLE groups ADD COLUMN space_id INTEGER NOT NULL DEFAULT 0`,
			`ALTER TABLE invites ADD COLUMN space_id INTEGER`,
			`UPDATE equipments SET space_id = (SELECT id FROM spaces WHERE slug = 'my-space')`,
			`UPDATE groups SET space_id = (SELECT id FROM spaces WHERE slug = 'my-space')`,
			// An invite into a space works only while its creator is an owner.
			// The invites whose creator was removed or is no longer an admin
			// would not have an owner as creator, so they could not work.
			`DELETE FROM invites WHERE created_by IS NULL OR created_by NOT IN (SELECT id FROM accounts WHERE admin = 1)`,
			`UPDATE invites SET space_id = (SELECT id FROM spaces WHERE slug = 'my-space')`,
			`CREATE INDEX idx_equipments_space_id ON equipments(space_id)`,
			`CREATE INDEX idx_groups_space_id ON groups(space_id)`,

			// Admins own the space, every other account is a member.
			`INSERT INTO memberships (space_id, account_id, role)
				SELECT (SELECT id FROM spaces WHERE slug = 'my-space'), id, CASE WHEN admin = 1 THEN 'owner' ELSE 'member' END
				FROM accounts`,

			// An intervention with no equipment, or one that no longer
			// exists, takes its task's equipment when that exists.
			`UPDATE interventions SET equipment_id = (
					SELECT t.equipment_id FROM tasks t
					WHERE t.id = interventions.task_id AND t.equipment_id IN (SELECT id FROM equipments)
				)
				WHERE (equipment_id IS NULL OR equipment_id NOT IN (SELECT id FROM equipments))
				AND task_id IN (SELECT t.id FROM tasks t WHERE t.equipment_id IN (SELECT id FROM equipments))`,
			// What still reaches no equipment is deleted, with its photo rows.
			`DELETE FROM intervention_files WHERE intervention_id IN (
				SELECT id FROM interventions WHERE equipment_id IS NULL OR equipment_id NOT IN (SELECT id FROM equipments)
			)`,
			`DELETE FROM interventions WHERE equipment_id IS NULL OR equipment_id NOT IN (SELECT id FROM equipments)`,
			// The same for the documents of an equipment that no longer exists.
			`DELETE FROM equipment_files WHERE equipment_id NOT IN (SELECT id FROM equipments)`,
			`DELETE FROM tasks WHERE equipment_id NOT IN (SELECT id FROM equipments)`,
		},
	},
	{
		Version: plainDatesSchemaVersion,
		// Calendar dates are plain dates (#72, doc/data-model.md "Upgrade
		// (schema 14)"). The intervention date was a timestamp: the browser's
		// local midnight of the picked day, as a UTC instant. It becomes the
		// UTC date nearest to that instant (+11 hours 59 minutes, then the
		// date), which is the picked day from UTC−12 to UTC+11 whatever the
		// server's timezone. A timestamp at exactly 12:00 UTC (what older
		// versions and an import stored, and the old UI showed its UTC date)
		// keeps its own UTC date; that is why it is not +12 hours, which costs
		// UTC+12 a day early. The table is recreated because the go-sqlite3 driver
		// turns a TIMESTAMP or DATE column into a time.Time: the declared type
		// has to be TEXT. The ids and the AUTOINCREMENT sequence are kept.
		SQL: []string{
			`CREATE TABLE interventions_new (
				id INTEGER PRIMARY KEY AUTOINCREMENT,
				task_id INTEGER,
				equipment_id INTEGER,
				exceptional_label TEXT,
				date TEXT NOT NULL,
				location TEXT,
				performed_by TEXT,
				comments TEXT,
				hours_at REAL,
				created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
				updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
				expiry_date TEXT,
				FOREIGN KEY (task_id) REFERENCES tasks(id),
				FOREIGN KEY (equipment_id) REFERENCES equipments(id)
			)`,
			// A date SQLite cannot read keeps its first ten characters.
			`INSERT INTO interventions_new
				(id, task_id, equipment_id, exceptional_label, date, location, performed_by, comments, hours_at, created_at, updated_at, expiry_date)
				SELECT id, task_id, equipment_id, exceptional_label,
					COALESCE(date(date, '+11 hours', '+59 minutes'), substr(date, 1, 10)),
					location, performed_by, comments, hours_at, created_at, updated_at, expiry_date
				FROM interventions`,
			`DELETE FROM sqlite_sequence WHERE name = 'interventions_new'`,
			`INSERT INTO sqlite_sequence (name, seq)
				SELECT 'interventions_new', seq FROM sqlite_sequence WHERE name = 'interventions'`,
			// The intervention_files rows survive this drop only because
			// foreign keys are off on this connection (the go-sqlite3 default,
			// as in migration 3). Turning enforcement on would need the rows
			// saved and restored around the rebuild.
			`DROP TABLE interventions`,
			`ALTER TABLE interventions_new RENAME TO interventions`,
			// The dates that were already plain dates are left alone, except
			// a value longer than ten characters, cut to its first ten.
			`UPDATE equipments SET commissioned_at = substr(commissioned_at, 1, 10) WHERE length(commissioned_at) > 10`,
			`UPDATE equipments SET decommissioned_at = substr(decommissioned_at, 1, 10) WHERE length(decommissioned_at) > 10`,
			`UPDATE tasks SET current_expiry_date = substr(current_expiry_date, 1, 10) WHERE length(current_expiry_date) > 10`,
			`UPDATE interventions SET expiry_date = substr(expiry_date, 1, 10) WHERE length(expiry_date) > 10`,
		},
	},
	{
		Version: taskPhotosSchemaVersion,
		// The photos of a task (#26), like intervention_files. An empty table:
		// the upgrade changes no row.
		SQL: []string{
			`CREATE TABLE task_files (
				task_id INTEGER NOT NULL,
				file_path TEXT PRIMARY KEY,
				original_name TEXT NOT NULL,
				uploaded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
				FOREIGN KEY (task_id) REFERENCES tasks(id)
			)`,
		},
	},
	{
		Version: secondFactorSchemaVersion,
		// The second factor (#236, doc/accounts.md "Second factor"). The
		// secret is in clear: the server needs it to compute the codes
		// (ADR 0012); the recovery codes are hashes. One row per account,
		// unconfirmed (a setup) until its first code is accepted. A pending
		// session (slice of the sign-in code step) opens only the code
		// step and counts its wrong codes.
		SQL: []string{
			`CREATE TABLE second_factors (
				account_id INTEGER PRIMARY KEY,
				secret BLOB NOT NULL,
				last_step INTEGER,
				created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
				confirmed_at TIMESTAMP,
				FOREIGN KEY (account_id) REFERENCES accounts(id)
			)`,
			`CREATE TABLE recovery_codes (
				id INTEGER PRIMARY KEY AUTOINCREMENT,
				account_id INTEGER NOT NULL,
				code_hash TEXT NOT NULL,
				FOREIGN KEY (account_id) REFERENCES accounts(id)
			)`,
			`CREATE INDEX idx_recovery_codes_account_id ON recovery_codes(account_id)`,
			`ALTER TABLE sessions ADD COLUMN pending INTEGER NOT NULL DEFAULT 0`,
			`ALTER TABLE sessions ADD COLUMN wrong_codes INTEGER NOT NULL DEFAULT 0`,
		},
	},
	{
		Version: meterStartSchemaVersion,
		// No row gets a value: no stored intervention becomes a replacement.
		SQL: []string{`ALTER TABLE interventions ADD COLUMN meter_start REAL`},
	},
	{
		Version: redesignSchemaVersion,
		// The v3.0.0 redesign (#315). No existing row gets a value: no task
		// is set aside, every space draws none, and the photo table is
		// empty. equipment_photos is registered as a kind of the
		// attachments module, so the startup check and the orphan cleanup
		// cover it (doc/file-storage.md).
		SQL: []string{
			`ALTER TABLE tasks ADD COLUMN aside_reason TEXT`,
			`ALTER TABLE tasks ADD COLUMN aside_note TEXT`,
			`ALTER TABLE tasks ADD COLUMN aside_until TEXT`,
			`ALTER TABLE tasks ADD COLUMN aside_since TEXT`,
			`ALTER TABLE spaces ADD COLUMN drawing TEXT NOT NULL DEFAULT 'none'`,
			`CREATE TABLE equipment_photos (
				equipment_id INTEGER NOT NULL UNIQUE,
				file_path TEXT PRIMARY KEY,
				original_name TEXT NOT NULL,
				uploaded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
				FOREIGN KEY (equipment_id) REFERENCES equipments(id)
			)`,
		},
	},
	{
		Version: uploadKeySchemaVersion,
		// The upload key of an intervention photo (#363): a random key the
		// browser makes when the photo is chosen, stored with the photo and
		// answered in its File, so Log work's Try again compares keys
		// instead of downloading the stored bytes. Existing rows keep none.
		SQL: []string{`ALTER TABLE intervention_files ADD COLUMN upload_key TEXT`},
	},
	{
		Version: severalPhotosSchemaVersion,
		// Several photos per equipment (#365, doc/data-model.md "Upgrade
		// (schema 20)"). SQLite cannot drop the old UNIQUE on equipment_id,
		// so the table is rebuilt. Every existing photo is its equipment's
		// main one, at position 0; its file is not touched.
		SQL: []string{
			`CREATE TABLE equipment_photos_new (
				equipment_id INTEGER NOT NULL,
				file_path TEXT PRIMARY KEY,
				original_name TEXT NOT NULL,
				uploaded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
				position INTEGER NOT NULL DEFAULT 0,
				is_main INTEGER NOT NULL DEFAULT 0,
				copied_from TEXT,
				FOREIGN KEY (equipment_id) REFERENCES equipments(id)
			)`,
			`INSERT INTO equipment_photos_new (equipment_id, file_path, original_name, uploaded_at, position, is_main)
			 SELECT equipment_id, file_path, original_name, uploaded_at, 0, 1 FROM equipment_photos`,
			`DROP TABLE equipment_photos`,
			`ALTER TABLE equipment_photos_new RENAME TO equipment_photos`,
			`CREATE UNIQUE INDEX idx_equipment_photos_main ON equipment_photos(equipment_id) WHERE is_main = 1`,
		},
	},
	{
		Version: accessTokensSchemaVersion,
		SQL: []string{
			// AUTOINCREMENT: the id of a revoked token is never used again.
			`CREATE TABLE access_tokens (
				id INTEGER PRIMARY KEY AUTOINCREMENT,
				account_id INTEGER NOT NULL,
				name TEXT NOT NULL,
				token_hash TEXT NOT NULL UNIQUE,
				level TEXT NOT NULL,
				created_at DATETIME NOT NULL,
				expires_at DATETIME,
				last_used_on TEXT
			)`,
			`CREATE INDEX idx_access_tokens_account_id ON access_tokens(account_id)`,
			`CREATE TABLE access_token_spaces (
				token_id INTEGER NOT NULL,
				space_id INTEGER NOT NULL,
				PRIMARY KEY (token_id, space_id)
			)`,
		},
	},
	{
		Version: localeSchemaVersion,
		// Locale fields for accounts (#385, #390, doc/accounts.md "Language and
		// region"): nullable language and region columns. Existing accounts
		// keep both as NULL (Automatic).
		SQL: []string{
			`ALTER TABLE accounts ADD COLUMN language TEXT`,
			`ALTER TABLE accounts ADD COLUMN region TEXT`,
		},
	},
}

// schemaV1Tables defines the schema as of version 1. Used when creating a
// fresh database.
var schemaV1Tables = []string{
	`CREATE TABLE IF NOT EXISTS equipments (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL,
		description TEXT,
		tracks_hours INTEGER NOT NULL DEFAULT 0,
		hours REAL,
		hours_updated_at TIMESTAMP,
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	)`,
	`CREATE TABLE IF NOT EXISTS tasks (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		equipment_id INTEGER NOT NULL,
		name TEXT NOT NULL,
		description TEXT,
		hours_interval INTEGER,
		months_interval INTEGER,
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		FOREIGN KEY (equipment_id) REFERENCES equipments(id)
	)`,
	`CREATE TABLE IF NOT EXISTS interventions (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		task_id INTEGER NOT NULL,
		date TIMESTAMP NOT NULL,
		location TEXT,
		comments TEXT,
		hours_at REAL,
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		FOREIGN KEY (task_id) REFERENCES tasks(id)
	)`,
}

// legacyAlters catches DBs created by pre-meta binaries that may be missing
// columns added between the first release and the introduction of the meta
// table. Applied exactly once during bootstrap of an existing DB; errors are
// ignored because columns may already exist.
var legacyAlters = []string{
	"ALTER TABLE equipments ADD COLUMN tracks_hours INTEGER NOT NULL DEFAULT 0",
	"ALTER TABLE equipments ADD COLUMN hours REAL",
	"ALTER TABLE equipments ADD COLUMN hours_updated_at TIMESTAMP",
	"ALTER TABLE interventions ADD COLUMN hours_at REAL",
}

func ensureMetaTable(db *sql.DB) error {
	_, err := db.Exec(`CREATE TABLE IF NOT EXISTS meta (
		key   TEXT PRIMARY KEY,
		value TEXT NOT NULL
	)`)
	return err
}

func readSchemaVersion(db *sql.DB) (int, bool, error) {
	var s string
	err := db.QueryRow(`SELECT value FROM meta WHERE key = 'schema_version'`).Scan(&s)
	if err == sql.ErrNoRows {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, err
	}
	var v int
	if _, err := fmt.Sscanf(s, "%d", &v); err != nil {
		return 0, false, fmt.Errorf("meta.schema_version is not an integer: %q", s)
	}
	return v, true, nil
}

func writeSchemaVersion(tx *sql.Tx, v int) error {
	_, err := tx.Exec(
		`INSERT INTO meta(key, value) VALUES('schema_version', ?)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
		fmt.Sprintf("%d", v),
	)
	return err
}

func tableExists(db *sql.DB, name string) (bool, error) {
	var n string
	err := db.QueryRow(
		`SELECT name FROM sqlite_master WHERE type='table' AND name=?`, name,
	).Scan(&n)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

// bootstrapSchemaVersion records an initial schema_version in `meta` if it is
// absent. A fresh DB has the v1 schema created from scratch. An existing DB
// from before the meta table was introduced gets the legacy column ALTERs
// replayed (idempotently) and is marked as v1.
func bootstrapSchemaVersion(db *sql.DB) error {
	if _, present, err := readSchemaVersion(db); err != nil {
		return err
	} else if present {
		return nil
	}

	existing, err := tableExists(db, "equipments")
	if err != nil {
		return err
	}

	if existing {
		for _, a := range legacyAlters {
			db.Exec(a) // best-effort; columns may already exist
		}
	} else {
		for _, stmt := range schemaV1Tables {
			if _, err := db.Exec(stmt); err != nil {
				return fmt.Errorf("create v1 schema: %w", err)
			}
		}
	}

	tx, err := db.Begin()
	if err != nil {
		return err
	}
	if err := writeSchemaVersion(tx, 1); err != nil {
		tx.Rollback()
		return err
	}
	return tx.Commit()
}

func applyPendingMigrations(db *sql.DB) error {
	current, _, err := readSchemaVersion(db)
	if err != nil {
		return err
	}
	for _, m := range migrations {
		if m.Version <= current {
			continue
		}
		if m.Version > CurrentSchemaVersion {
			return fmt.Errorf("migration v%d exceeds CurrentSchemaVersion=%d", m.Version, CurrentSchemaVersion)
		}
		tx, err := db.Begin()
		if err != nil {
			return err
		}
		for _, stmt := range m.SQL {
			if _, err := tx.Exec(stmt); err != nil {
				tx.Rollback()
				return fmt.Errorf("migration v%d failed: %w", m.Version, err)
			}
		}
		if err := writeSchemaVersion(tx, m.Version); err != nil {
			tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	return nil
}

func refuseFutureDB(db *sql.DB) error {
	current, _, err := readSchemaVersion(db)
	if err != nil {
		return err
	}
	if current > CurrentSchemaVersion {
		return fmt.Errorf(
			"database schema_version=%d is newer than this binary supports (max=%d); upgrade the binary",
			current, CurrentSchemaVersion,
		)
	}
	return nil
}

func writeAppVersion(db *sql.DB, appVersion string) error {
	_, err := db.Exec(
		`INSERT INTO meta(key, value) VALUES('app_version', ?)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
		appVersion,
	)
	return err
}
