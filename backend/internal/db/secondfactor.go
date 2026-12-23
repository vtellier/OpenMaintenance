package db

import (
	"database/sql"
	"errors"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/accounts"
)

// SecondFactorSetupValidity is how long a setup waits for its first code;
// the server removes unconfirmed setups at startup (doc/accounts.md,
// "Turning it on").
const SecondFactorSetupValidity = 15 * time.Minute

// PendingSessionLifetime is how long a pending session waits for its code
// (doc/accounts.md, "Signing in with a second factor").
const PendingSessionLifetime = 5 * time.Minute

// pendingSessionMaxWrongCodes ends a pending session after this many wrong
// codes.
const pendingSessionMaxWrongCodes = 5

// The writes below refuse, with these errors, what another request at the same
// time already did: what the caller read before the write may be out of date.
var (
	// ErrSecondFactorOn: a setup would replace a second factor that is on.
	ErrSecondFactorOn = errors.New("the second factor is already on")
	// ErrNoSetupOpen: there is no setup left to confirm.
	ErrNoSetupOpen = errors.New("no second-factor setup is open")
	// ErrCodeUsed: the step of the code, or a later one, was already accepted.
	ErrCodeUsed = errors.New("the code was already used")
)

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
// replacing a previous setup. It returns ErrSecondFactorOn, and changes
// nothing, when the second factor is already on.
func StartSecondFactorSetup(q execer, accountID int64, secret []byte, now time.Time) error {
	now = now.UTC().Truncate(time.Second)
	res, err := q.Exec(`
		INSERT INTO second_factors (account_id, secret, last_step, created_at)
		VALUES (?, ?, NULL, ?)
		ON CONFLICT(account_id) DO UPDATE SET
			secret = excluded.secret, last_step = NULL,
			created_at = excluded.created_at
		WHERE confirmed_at IS NULL`,
		accountID, secret, now,
	)
	return errIfNoRow(res, err, ErrSecondFactorOn)
}

// errIfNoRow turns a conditional write that changed no row into none.
func errIfNoRow(res sql.Result, err, none error) error {
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return none
	}
	return nil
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

// confirmedSecondFactor says whether the account's second factor is on,
// inside the caller's transaction.
func confirmedSecondFactor(tx *sql.Tx, accountID int64) (bool, error) {
	var confirmed sql.NullTime
	err := tx.QueryRow(`SELECT confirmed_at FROM second_factors WHERE account_id = ?`, accountID).Scan(&confirmed)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return confirmed.Valid, nil
}

// ConfirmSecondFactor turns the setup on, in one transaction: it records
// the step of the first accepted code (so the same code cannot sign in),
// stores the account's first recovery-code hashes, and ends the account's
// other sessions, which were opened without a code. The session in use
// stays. It returns ErrNoSetupOpen, and changes nothing, when the setup is
// gone or already confirmed: the recovery codes shown then stay the valid ones.
func ConfirmSecondFactor(db *sql.DB, accountID, keepSessionID, step int64, now time.Time, recoveryHashes []string) error {
	now = now.UTC().Truncate(time.Second)
	return InTx(db, func(tx *sql.Tx) error {
		res, err := tx.Exec(`
			UPDATE second_factors SET confirmed_at = ?, last_step = ?
			WHERE account_id = ? AND confirmed_at IS NULL`,
			now, step, accountID,
		)
		if err := errIfNoRow(res, err, ErrNoSetupOpen); err != nil {
			return err
		}
		if err := storeRecoveryCodes(tx, accountID, recoveryHashes); err != nil {
			return err
		}
		_, err = tx.Exec(`DELETE FROM sessions WHERE account_id = ? AND id <> ?`, accountID, keepSessionID)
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

// RemoveSecondFactorForAccount is `account remove-second-factor`
// (doc/accounts.md, "Server commands"): for a lost phone with no recovery
// code left, it deletes the account's second factor, its setup in progress
// if any, and its recovery codes, and ends every session of the account, a
// pending one included — the lost phone may hold one. had says the account
// had a second factor; the password stays either way. It returns
// ErrAccountNotFound for an unknown username.
func RemoveSecondFactorForAccount(db *sql.DB, username string) (acc Account, had bool, err error) {
	name, nerr := accounts.NormalizeUsername(username)
	if nerr != nil {
		return Account{}, false, ErrAccountNotFound
	}
	err = InTx(db, func(tx *sql.Tx) error {
		if err := tx.QueryRow(`SELECT `+accountColumns+` FROM accounts WHERE username = ?`, name).
			Scan(accountDest(&acc)...); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return ErrAccountNotFound
			}
			return err
		}
		on, err := confirmedSecondFactor(tx, acc.ID)
		if err != nil {
			return err
		}
		had = on
		if !on {
			// An account without a second factor changes nothing (the
			// sessions stay), and the command says so.
			return nil
		}
		if _, err := tx.Exec(`DELETE FROM sessions WHERE account_id = ?`, acc.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM second_factors WHERE account_id = ?`, acc.ID); err != nil {
			return err
		}
		_, err = tx.Exec(`DELETE FROM recovery_codes WHERE account_id = ?`, acc.ID)
		return err
	})
	if err != nil {
		return Account{}, false, err
	}
	return acc, had, nil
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

// CreatePendingSession stores a session that waits for a sign-in code: it
// opens nothing but the code step, and ends in 5 minutes. It returns its
// token. Unlike an ordinary sign-in it writes no "last seen": the account
// was not seen until its code is right.
func CreatePendingSession(q execer, accountID int64, now time.Time) (token string, expiresAt time.Time, err error) {
	token, hash, err := accounts.NewToken()
	if err != nil {
		return "", time.Time{}, err
	}
	now = now.UTC().Truncate(time.Second)
	expiresAt = now.Add(PendingSessionLifetime)
	_, err = q.Exec(`
		INSERT INTO sessions (account_id, token_hash, created_at, last_used_at, expires_at, pending)
		VALUES (?, ?, ?, ?, ?, 1)`,
		accountID, hash, now, now, expiresAt,
	)
	return token, expiresAt, err
}

// FailPendingCode counts a wrong code on the pending session. ended says it
// has reached its limit, and the session was deleted: the person starts
// again from the password.
func FailPendingCode(db *sql.DB, sessionID int64) (ended bool, err error) {
	err = InTx(db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`UPDATE sessions SET wrong_codes = wrong_codes + 1 WHERE id = ?`, sessionID); err != nil {
			return err
		}
		res, err := tx.Exec(`DELETE FROM sessions WHERE id = ? AND wrong_codes >= ?`, sessionID, pendingSessionMaxWrongCodes)
		if err != nil {
			return err
		}
		n, err := res.RowsAffected()
		ended = n > 0
		return err
	})
	return ended, err
}

// FinishPendingSession ends the pending session and opens an ordinary one
// for the account, atomically: a right code signs the person in with a new
// token, so nothing of the pending session remains. The ordinary session's
// creation writes the account's "last seen".
func FinishPendingSession(db *sql.DB, pendingID, accountID int64, now time.Time) (token string, expiresAt time.Time, err error) {
	now = now.UTC().Truncate(time.Second)
	err = InTx(db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`DELETE FROM sessions WHERE id = ?`, pendingID); err != nil {
			return err
		}
		token, expiresAt, err = CreateSession(tx, accountID, now)
		return err
	})
	return token, expiresAt, err
}

// RecordAcceptedStep stores the step of a right code, so the same code cannot
// be accepted again (the once-only rule). The write is what accepts the code:
// it returns ErrCodeUsed when this step or a later one is already recorded, so
// of two requests with one code, only one passes.
func RecordAcceptedStep(db *sql.DB, accountID int64, step int64) error {
	res, err := db.Exec(`
		UPDATE second_factors SET last_step = ?
		WHERE account_id = ? AND (last_step IS NULL OR last_step < ?)`,
		step, accountID, step,
	)
	return errIfNoRow(res, err, ErrCodeUsed)
}
