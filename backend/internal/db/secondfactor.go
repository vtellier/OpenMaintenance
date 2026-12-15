package db

import (
	"database/sql"
	"time"
)

// SecondFactorSetupValidity is how long a setup waits for its first code;
// the server removes unconfirmed setups at startup (doc/accounts.md,
// "Turning it on").
const SecondFactorSetupValidity = 15 * time.Minute

// SecondFactor is an account's second factor: the secret its authenticator
// app holds, the last time step whose code was accepted (the once-only
// rule), and when the setup was confirmed — nil while it waits for the
// account's first code.
type SecondFactor struct {
	AccountID   int64
	Secret      []byte
	LastStep    int64 // -1 until a code is accepted
	CreatedAt   time.Time
	ConfirmedAt *time.Time
}

// StartSecondFactorSetup stores a secret for the account to confirm,
// replacing a previous setup. The caller refuses when the second factor is
// already on, so no confirmed row is replaced.
func StartSecondFactorSetup(q execer, accountID int64, secret []byte, now time.Time) error {
	now = now.UTC().Truncate(time.Second)
	_, err := q.Exec(`
		INSERT INTO second_factors (account_id, secret, last_step, created_at)
		VALUES (?, ?, NULL, ?)
		ON CONFLICT(account_id) DO UPDATE SET
			secret = excluded.secret, last_step = NULL,
			created_at = excluded.created_at, confirmed_at = NULL`,
		accountID, secret, now,
	)
	return err
}

// GetSecondFactor returns the account's second factor, confirmed or a setup
// in progress. ok is false when it has none.
func GetSecondFactor(db *sql.DB, accountID int64) (sf SecondFactor, ok bool, err error) {
	var lastStep sql.NullInt64
	var confirmed sql.NullTime
	err = db.QueryRow(`
		SELECT secret, last_step, created_at, confirmed_at
		FROM second_factors WHERE account_id = ?`, accountID,
	).Scan(&sf.Secret, &lastStep, &sf.CreatedAt, &confirmed)
	if err == sql.ErrNoRows {
		return SecondFactor{}, false, nil
	}
	if err != nil {
		return SecondFactor{}, false, err
	}
	sf.AccountID = accountID
	sf.LastStep = -1
	if lastStep.Valid {
		sf.LastStep = lastStep.Int64
	}
	if confirmed.Valid {
		t := confirmed.Time.UTC()
		sf.ConfirmedAt = &t
	}
	return sf, true, nil
}

// ConfirmSecondFactor turns the setup on, in one transaction: it records
// the step of the first accepted code (so the same code cannot sign in),
// stores the account's first recovery-code hashes, and ends the account's
// other sessions, which were opened without a code. The session in use
// stays.
func ConfirmSecondFactor(db *sql.DB, accountID, keepSessionID, step int64, now time.Time, recoveryHashes []string) error {
	now = now.UTC().Truncate(time.Second)
	return InTx(db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`
			UPDATE second_factors SET confirmed_at = ?, last_step = ?
			WHERE account_id = ? AND confirmed_at IS NULL`,
			now, step, accountID,
		); err != nil {
			return err
		}
		if err := storeRecoveryCodes(tx, accountID, recoveryHashes); err != nil {
			return err
		}
		_, err := tx.Exec(`DELETE FROM sessions WHERE account_id = ? AND id <> ?`, accountID, keepSessionID)
		return err
	})
}

// RemoveSecondFactor deletes the account's second factor, its setup in
// progress if any, and its recovery codes. Nothing else changes: no session
// ends (doc/accounts.md, "Turning it off").
func RemoveSecondFactor(db *sql.DB, accountID int64) error {
	return InTx(db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`DELETE FROM second_factors WHERE account_id = ?`, accountID); err != nil {
			return err
		}
		_, err := tx.Exec(`DELETE FROM recovery_codes WHERE account_id = ?`, accountID)
		return err
	})
}

// StoreRecoveryCodes replaces the account's recovery-code hashes with a new
// set, together (doc/accounts.md, "New recovery codes").
func StoreRecoveryCodes(db *sql.DB, accountID int64, hashes []string) error {
	return InTx(db, func(tx *sql.Tx) error {
		return storeRecoveryCodes(tx, accountID, hashes)
	})
}

// storeRecoveryCodes deletes the account's recovery codes and stores the
// given hashes in their place. The caller runs it inside a transaction.
func storeRecoveryCodes(tx *sql.Tx, accountID int64, hashes []string) error {
	if _, err := tx.Exec(`DELETE FROM recovery_codes WHERE account_id = ?`, accountID); err != nil {
		return err
	}
	for _, hash := range hashes {
		if _, err := tx.Exec(`INSERT INTO recovery_codes (account_id, code_hash) VALUES (?, ?)`, accountID, hash); err != nil {
			return err
		}
	}
	return nil
}

// ConsumeRecoveryCode uses a recovery code up: the hash goes and the code
// cannot work again. ok is false for a code the account does not hold.
func ConsumeRecoveryCode(db *sql.DB, accountID int64, hash string) (ok bool, err error) {
	res, err := db.Exec(`DELETE FROM recovery_codes WHERE account_id = ? AND code_hash = ?`, accountID, hash)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

// CountRecoveryCodes is how many of the account's recovery codes are left.
func CountRecoveryCodes(db *sql.DB, accountID int64) (int, error) {
	var n int
	err := db.QueryRow(`SELECT COUNT(*) FROM recovery_codes WHERE account_id = ?`, accountID).Scan(&n)
	return n, err
}

// DeleteUnconfirmedSetups removes the setups that never saw their first
// code; the server does so at startup, with the expired sessions.
func DeleteUnconfirmedSetups(db *sql.DB, now time.Time) error {
	_, err := db.Exec(`
		DELETE FROM second_factors
		WHERE confirmed_at IS NULL AND created_at <= ?`,
		now.UTC().Truncate(time.Second).Add(-SecondFactorSetupValidity),
	)
	return err
}
