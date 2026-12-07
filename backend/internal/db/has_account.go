package db

import (
	"database/sql"
	"errors"
	"io/fs"
	"net/url"
	"os"

	"github.com/vtellier/OpenMaintenance/internal/filestore"
)

// accountsSchemaVersion is the schema version that added the accounts table.
const accountsSchemaVersion = 11

// HasAccount reports whether an account exists, without writing anything: the
// database is opened read-only, and nothing is created, migrated or backed
// up. A database that is missing, has no schema version, is older than the
// accounts table, or has no account, has none (#228).
func HasAccount(dbPath string) (bool, error) {
	dbPath, err := filestore.ResolveDBPath(dbPath)
	if err != nil {
		return false, err
	}
	if _, err := os.Stat(dbPath); errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}

	uri := (&url.URL{Scheme: "file", Path: dbPath, RawQuery: "mode=ro"}).String()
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
	var exists bool
	err = conn.QueryRow(`SELECT EXISTS (SELECT 1 FROM accounts)`).Scan(&exists)
	return exists, err
}
