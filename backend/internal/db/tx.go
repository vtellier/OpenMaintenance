package db

import "database/sql"

// InTx runs fn in one transaction, committed only when fn succeeds: writes
// that belong together, such as an intervention and the hour-meter reading it
// raises, are stored together or not at all.
func InTx(db *sql.DB, fn func(tx *sql.Tx) error) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback() // no-op once committed

	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

// InWriteTx is InTx for a transaction that reads before it writes, as the
// batch log and its undo do. It takes the database's write lock before
// anything else: a transaction that reads first and writes after fails at once
// with "database is locked" under a concurrent writer, because SQLite refuses
// a lock upgrade after reads to avoid a deadlock, where one that holds the
// write lock from the start waits for it (the driver's busy timeout). The lock
// is taken by a write that changes nothing.
func InWriteTx(db *sql.DB, fn func(tx *sql.Tx) error) error {
	return InTx(db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`UPDATE meta SET value = value WHERE key = 'schema_version'`); err != nil {
			return err
		}
		return fn(tx)
	})
}
