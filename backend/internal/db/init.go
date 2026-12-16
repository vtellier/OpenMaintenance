package db

import (
	"database/sql"
	"errors"
	"io/fs"
	"os"
	"time"

	_ "github.com/mattn/go-sqlite3"
	"github.com/vtellier/OpenMaintenance/internal/filestore"
)

// InitDB opens the database for the server: it takes the startup backup every
// time, migrates, then deletes the sessions, set-password links and invites
// that have expired, and the second-factor setups never confirmed.
func InitDB(dbPath, appVersion string, backupCfg BackupConfig) (*sql.DB, error) {
	database, err := open(dbPath, appVersion, backupCfg, false)
	if err != nil {
		return nil, err
	}
	// After the migrations and the startup backup; resolved again because
	// open resolves the path for itself.
	if resolved, err := filestore.ResolveDBPath(dbPath); err == nil {
		cleanOrphansAtStartup(database, resolved, backupCfg.Path)
	}
	now := time.Now()
	for _, deleteExpired := range []func(*sql.DB, time.Time) error{DeleteExpiredSessions, DeleteExpiredPasswordLinks, DeleteExpiredInvites, DeleteUnconfirmedSetups} {
		if err := deleteExpired(database, now); err != nil {
			database.Close()
			return nil, err
		}
	}
	return database, nil
}

// OpenForCommand opens the database for a server command such as
// `account add`: the same checks and migrations as the server, but the backup
// is taken only when the database needs migrating.
func OpenForCommand(dbPath, appVersion string, backupCfg BackupConfig) (*sql.DB, error) {
	return open(dbPath, appVersion, backupCfg, true)
}

func open(dbPath, appVersion string, backupCfg BackupConfig, backupOnlyToMigrate bool) (*sql.DB, error) {
	dbPath, err := filestore.ResolveDBPath(dbPath)
	if err != nil {
		return nil, err
	}

	// Before the backup: a database cut off from its files/ directory must not
	// write an archive, nor rotate a good one away.
	if err := checkFilesAtStartup(dbPath); err != nil {
		return nil, err
	}
	if backupOnlyToMigrate {
		migrates, err := needsMigration(dbPath)
		if err != nil {
			return nil, err
		}
		if !migrates {
			backupCfg.Enabled = false
		}
	}
	if err := BackupDB(dbPath, backupCfg); err != nil {
		return nil, err
	}

	db, err := sql.Open("sqlite3", dbPath)
	if err != nil {
		return nil, err
	}

	if err := ensureMetaTable(db); err != nil {
		db.Close()
		return nil, err
	}
	if err := refuseFutureDB(db); err != nil {
		db.Close()
		return nil, err
	}
	if err := bootstrapSchemaVersion(db); err != nil {
		db.Close()
		return nil, err
	}
	if err := applyPendingMigrations(db); err != nil {
		db.Close()
		return nil, err
	}
	if err := writeAppVersion(db, appVersion); err != nil {
		db.Close()
		return nil, err
	}

	return db, nil
}

// needsMigration reports whether the existing database at dbPath is behind the
// schema this binary expects, or has no schema version yet. A database that
// does not exist yet is created, not migrated: there is nothing to back up.
func needsMigration(dbPath string) (bool, error) {
	if _, err := os.Stat(dbPath); errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	conn, err := sql.Open("sqlite3", dbPath)
	if err != nil {
		return false, err
	}
	defer conn.Close()

	hasMeta, err := tableExists(conn, "meta")
	if err != nil || !hasMeta {
		return err == nil, err
	}
	version, present, err := readSchemaVersion(conn)
	if err != nil {
		return false, err
	}
	return !present || version < CurrentSchemaVersion, nil
}
