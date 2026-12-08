package db

import (
	"database/sql"
	"errors"
	"io/fs"
	"net/url"
	"os"

	"github.com/mattn/go-sqlite3"
	"github.com/vtellier/OpenMaintenance/internal/filestore"
)

// HasAccount reports whether an account exists, without writing anything of
// its own: the database is opened read-only, and nothing is created, migrated
// or backed up. A database that is missing, has no schema version, is older
// than the accounts table, or has no account, has none (#228).
//
// The one write is not ours: a crash in the middle of a save leaves a hot
// journal, which SQLite rolls back before any read, and a read-only connection
// cannot. Then the database is reopened read-write, which only rolls the save
// back, as any open does (#249). It is never opened with rwc: a missing file
// is not created.
func HasAccount(dbPath string) (bool, error) {
	dbPath, err := filestore.ResolveDBPath(dbPath)
	if err != nil {
		return false, err
	}
	if _, err := os.Stat(dbPath); errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}

	has, err := hasAccountIn(dbPath, "ro")
	var sqliteErr sqlite3.Error
	if errors.As(err, &sqliteErr) && sqliteErr.ExtendedCode == sqlite3.ErrReadonlyRollback {
		return hasAccountIn(dbPath, "rw")
	}
	return has, err
}

// hasAccountIn reads the answer of HasAccount from the database at dbPath,
// opened in the given SQLite mode.
func hasAccountIn(dbPath, mode string) (bool, error) {
	uri := (&url.URL{Scheme: "file", Path: dbPath, RawQuery: "mode=" + mode}).String()
	conn, err := sql.Open("sqlite3", uri)
	if err != nil {
		return false, err
	}
	defer conn.Close()

	hasMeta, err := tableExists(conn, "meta")
	if err != nil || !hasMeta {
		return false, err
	}
	version, present, err := readSchemaVersion(conn)
	if err != nil || !present || version < accountsSchemaVersion {
		return false, err
	}
	return AccountsExist(conn)
}
