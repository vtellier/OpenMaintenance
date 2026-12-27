package db

import (
	"database/sql"
	"errors"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/accounts"
)

const (
	// SessionLifetime is how long a session lasts from its last use.
	SessionLifetime = 90 * 24 * time.Hour
	// SessionRenewAfter is the least time between two renewals, so a busy
	// session does not write to the database on every request.
	SessionRenewAfter = 24 * time.Hour
)

// AccountsExist reports whether the instance has any account: if not, it is
// open. Asked on every request, so that creating the first account turns
// sign-in on at once, even while the server runs.
func AccountsExist(db *sql.DB) (bool, error) {
	var exists bool
	err := db.QueryRow(`SELECT EXISTS (SELECT 1 FROM accounts)`).Scan(&exists)
	return exists, err
}

// FindAccountForSignIn returns the account of a typed username (any case) and
// its password hash, which is empty until a password is chosen. ok is false
// when the username is not valid or names no account.
func FindAccountForSignIn(db *sql.DB, username string) (acc Account, passwordHash string, ok bool, err error) {
	name, nerr := accounts.NormalizeUsername(username)
	if nerr != nil {
		return Account{}, "", false, nil
	}
	err = db.QueryRow(`SELECT `+accountColumns+`, password_hash FROM accounts WHERE username = ?`, name).
		Scan(append(accountDest(&acc), &passwordHash)...)
	if errors.Is(err, sql.ErrNoRows) {
		return Account{}, "", false, nil
	}
	return acc, passwordHash, err == nil, err
}

// sessionEnd is when a session last used at now ends.
func sessionEnd(now time.Time) time.Time { return now.Add(SessionLifetime) }

// CreateSession stores a new session for the account and returns its token,
// which is stored only as a hash, and the time the session ends.
func CreateSession(q execer, accountID int64, now time.Time) (token string, expiresAt time.Time, err error) {
	token, hash, err := accounts.NewToken()
	if err != nil {
		return "", time.Time{}, err
	}
	now = now.UTC().Truncate(time.Second)
	expiresAt = sessionEnd(now)
	_, err = q.Exec(
		`INSERT INTO sessions (account_id, token_hash, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?)`,
		accountID, hash, now, now, expiresAt,
	)
	if err != nil {
		return "", time.Time{}, err
	}
	// Signing in is a use: the account was last seen now (kept after sign-out).
	_, err = q.Exec(`UPDATE accounts SET last_seen_at = ? WHERE id = ?`, now, accountID)
	return token, expiresAt, err
}

// SessionUse is a session found for a request.
type SessionUse struct {
	ID      int64
	Account Account
	// ExpiresAt is when the session ends; Renewed says it was pushed back by
	// this use, so the cookie's Max-Age must follow.
	ExpiresAt time.Time
	Renewed   bool
	// Pending says the session waits for a sign-in code: it opens nothing
	// but the code step (doc/accounts.md, "Signing in with a second
	// factor").
	Pending bool
}

// UseSession finds the live session of a token a client sent, and pushes its
// end back if it was last used at least a day ago. ok is false for a token
// that names no session, or an expired one.
func UseSession(db *sql.DB, token string, now time.Time) (use SessionUse, ok bool, err error) {
	hash := accounts.HashToken(token)
	if hash == "" {
		return SessionUse{}, false, nil
	}
	now = now.UTC().Truncate(time.Second)

	var lastUsed time.Time
	var pending bool
	err = db.QueryRow(`
		SELECT s.id, s.last_used_at, s.expires_at, s.pending, a.id, a.username, a.admin, a.created_at, COALESCE(a.language, ''), COALESCE(a.region, '')
		FROM sessions s JOIN accounts a ON a.id = s.account_id
		WHERE s.token_hash = ?`, hash).
		Scan(&use.ID, &lastUsed, &use.ExpiresAt, &pending, &use.Account.ID, &use.Account.Username, &use.Account.Admin, &use.Account.CreatedAt, &use.Account.Language, &use.Account.Region)
	if errors.Is(err, sql.ErrNoRows) {
		return SessionUse{}, false, nil
	}
	if err != nil {
		return SessionUse{}, false, err
	}
	if !use.ExpiresAt.After(now) {
		return SessionUse{}, false, nil
	}
	use.Pending = pending
	if pending {
		// A pending session is never pushed back: it ends with its code
		// step's 5 minutes.
		return use, true, nil
	}
	if now.Sub(lastUsed) >= SessionRenewAfter {
		use.ExpiresAt = sessionEnd(now)
		use.Renewed = true
		// The renewal also records the account's last seen, once a day at most.
		err := InTx(db, func(tx *sql.Tx) error {
			if _, err := tx.Exec(`UPDATE sessions SET last_used_at = ?, expires_at = ? WHERE id = ?`, now, use.ExpiresAt, use.ID); err != nil {
				return err
			}
			_, err := tx.Exec(`UPDATE accounts SET last_seen_at = ? WHERE id = ?`, now, use.Account.ID)
			return err
		})
		if err != nil {
			return SessionUse{}, false, err
		}
	}
	return use, true, nil
}

// SetPasswordHash stores a new hash of the account's current password.
func SetPasswordHash(db *sql.DB, accountID int64, hash string) error {
	_, err := db.Exec(`UPDATE accounts SET password_hash = ? WHERE id = ?`, hash, accountID)
	return err
}

// DeleteSession ends one session.
func DeleteSession(db *sql.DB, id int64) error {
	_, err := db.Exec(`DELETE FROM sessions WHERE id = ?`, id)
	return err
}

// PasswordHash returns the account's stored password hash, empty until a
// password is chosen.
func PasswordHash(db *sql.DB, accountID int64) (string, error) {
	var hash string
	err := db.QueryRow(`SELECT password_hash FROM accounts WHERE id = ?`, accountID).Scan(&hash)
	return hash, err
}

// ChangePassword stores a new password hash and ends the account's sessions
// but the one in use, together.
func ChangePassword(db *sql.DB, accountID, keepSessionID int64, hash string) error {
	return InTx(db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`UPDATE accounts SET password_hash = ? WHERE id = ?`, hash, accountID); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM sessions WHERE account_id = ? AND id <> ?`, accountID, keepSessionID); err != nil {
			return err
		}
		return deleteAccessTokens(tx, accountID)
	})
}

// ErrLinkInvalid says a set-password link is expired, used or cancelled.
var ErrLinkInvalid = errors.New("this link has expired or was already used")

// PasswordLink is a live set-password link, found by its token.
type PasswordLink struct {
	ID      int64
	Account Account
}

// FindPasswordLink looks a link up by the token the client sent, without
// using it. ok is false for a token that names no link, or an expired one.
func FindPasswordLink(db *sql.DB, token string, now time.Time) (link PasswordLink, ok bool, err error) {
	hash := accounts.HashToken(token)
	if hash == "" {
		return PasswordLink{}, false, nil
	}
	var expiresAt time.Time
	err = db.QueryRow(`
		SELECT l.id, l.expires_at, a.id, a.username, a.admin, a.created_at, COALESCE(a.language, ''), COALESCE(a.region, '')
		FROM password_links l JOIN accounts a ON a.id = l.account_id
		WHERE l.token_hash = ?`, hash).
		Scan(append([]any{&link.ID, &expiresAt}, accountDest(&link.Account)...)...)
	if errors.Is(err, sql.ErrNoRows) {
		return PasswordLink{}, false, nil
	}
	if err != nil {
		return PasswordLink{}, false, err
	}
	if !expiresAt.After(now.UTC()) {
		return PasswordLink{}, false, nil
	}
	return link, true, nil
}

// UsePasswordLink uses a link up: it stores the password hash and ends every
// session of the account, all or nothing. It signs the browser in and
// returns its token — unless the account has a second factor, in which case
// it returns secondFactor and no session: the person signs in with the code
// step, so an intercepted link still needs the phone (doc/accounts.md,
// "Set-password links and resets"). It returns ErrLinkInvalid if the link
// was used or cancelled since it was found.
func UsePasswordLink(db *sql.DB, link PasswordLink, hash string, now time.Time) (token string, expiresAt time.Time, secondFactor bool, err error) {
	now = now.UTC().Truncate(time.Second)
	err = InTx(db, func(tx *sql.Tx) error {
		res, err := tx.Exec(`DELETE FROM password_links WHERE id = ? AND expires_at > ?`, link.ID, now)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil {
			return err
		} else if n == 0 {
			return ErrLinkInvalid
		}
		if _, err := tx.Exec(`UPDATE accounts SET password_hash = ? WHERE id = ?`, hash, link.Account.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM sessions WHERE account_id = ?`, link.Account.ID); err != nil {
			return err
		}
		if err := deleteAccessTokens(tx, link.Account.ID); err != nil {
			return err
		}
		if on, err := confirmedSecondFactor(tx, link.Account.ID); err != nil {
			return err
		} else if on {
			secondFactor = true
			return nil
		}
		token, expiresAt, err = CreateSession(tx, link.Account.ID, now)
		return err
	})
	return token, expiresAt, secondFactor, err
}

// DeleteExpiredSessions removes the sessions that have ended; the server does
// so at startup.
func DeleteExpiredSessions(db *sql.DB, now time.Time) error {
	_, err := db.Exec(`DELETE FROM sessions WHERE expires_at <= ?`, now.UTC().Truncate(time.Second))
	return err
}

// DeleteExpiredPasswordLinks removes the set-password links that have ended;
// the server does so at startup, with the sessions.
func DeleteExpiredPasswordLinks(db *sql.DB, now time.Time) error {
	_, err := db.Exec(`DELETE FROM password_links WHERE expires_at <= ?`, now.UTC().Truncate(time.Second))
	return err
}
