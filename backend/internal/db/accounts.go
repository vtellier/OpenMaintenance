package db

import (
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/accounts"
	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// accountColumns are the columns of an accounts row that make an Account, in
// the order accountDest fills them.
const accountColumns = `id, username, admin, created_at, COALESCE(language, ''), COALESCE(region, '')`

// accountDest lists what to scan accountColumns into. With a table alias a,
// the columns are a.id, a.username, a.admin, a.created_at, a.language, a.region
// (with COALESCE to convert NULL to empty string).
func accountDest(acc *Account) []any {
	return []any{&acc.ID, &acc.Username, &acc.Admin, &acc.CreatedAt, &acc.Language, &acc.Region}
}

// PasswordLinkValidity is how long a set-password link works.
const PasswordLinkValidity = 24 * time.Hour

var (
	ErrUsernameTaken   = errors.New("this username is already taken")
	ErrAccountNotFound = errors.New("no such account")
)

// Account is a row of the accounts table, without its password hash.
type Account struct {
	ID        int64
	Username  string
	Admin     bool
	CreatedAt time.Time
	// Language and region are the account's locale choices, or empty for Automatic.
	// Stored as BCP 47 tags (e.g. "fr", "es" for language; "FR", "ES" for region).
	Language string
	Region   string
}

// AddAccount creates an account without a password, and a set-password link
// for it, in one transaction. The first account is always an admin. It returns
// the link's token, which is stored only as a hash.
func AddAccount(db *sql.DB, username string, admin bool, now time.Time) (Account, string, error) {
	name, err := accounts.NormalizeUsername(username)
	if err != nil {
		return Account{}, "", err
	}
	now = now.UTC()

	var acc Account
	var token string
	err = InTx(db, func(tx *sql.Tx) error {
		var existing int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM accounts`).Scan(&existing); err != nil {
			return err
		}
		admin = admin || existing == 0

		id, err := insertAccount(tx, name, "", admin, now)
		if err != nil {
			return err
		}
		acc = Account{ID: id, Username: name, Admin: admin, CreatedAt: now, Language: "", Region: ""}
		token, _, err = replacePasswordLink(tx, id, now)
		return err
	})
	if err != nil {
		return Account{}, "", err
	}
	return acc, token, nil
}

// ResetPassword is `account reset-password`: it clears the account's
// password, ends all its sessions and issues a new set-password link, which
// cancels the previous one. The old password stops working at once.
// It returns the new link's token and the moment the link expires.
func ResetPassword(db *sql.DB, username string, now time.Time) (Account, string, time.Time, error) {
	name, err := accounts.NormalizeUsername(username)
	if err != nil {
		return Account{}, "", time.Time{}, ErrAccountNotFound
	}
	now = now.UTC()

	var acc Account
	var token string
	var expiresAt time.Time
	err = InTx(db, func(tx *sql.Tx) error {
		err := tx.QueryRow(`SELECT `+accountColumns+` FROM accounts WHERE username = ?`, name).
			Scan(accountDest(&acc)...)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrAccountNotFound
		}
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE accounts SET password_hash = '' WHERE id = ?`, acc.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM sessions WHERE account_id = ?`, acc.ID); err != nil {
			return err
		}
		if err := deleteAccessTokens(tx, acc.ID); err != nil {
			return err
		}
		token, expiresAt, err = replacePasswordLink(tx, acc.ID, now)
		return err
	})
	if err != nil {
		return Account{}, "", time.Time{}, err
	}
	return acc, token, expiresAt, nil
}

// replacePasswordLink cancels the account's previous link and stores a new
// one. It returns the token and the moment the link expires.
func replacePasswordLink(tx *sql.Tx, accountID int64, now time.Time) (string, time.Time, error) {
	token, hash, err := accounts.NewToken()
	if err != nil {
		return "", time.Time{}, err
	}
	if _, err := tx.Exec(`DELETE FROM password_links WHERE account_id = ?`, accountID); err != nil {
		return "", time.Time{}, err
	}
	expiresAt := now.Add(PasswordLinkValidity)
	if _, err := tx.Exec(
		`INSERT INTO password_links (account_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?)`,
		accountID, hash, now, expiresAt,
	); err != nil {
		return "", time.Time{}, fmt.Errorf("store password link: %w", err)
	}
	return token, expiresAt, nil
}

// insertAccount stores a new account and returns its id, or ErrUsernameTaken
// when the username (already normalized) is in use. passwordHash is empty for
// an account that has not chosen a password. language and region default to
// empty strings (NULL in the DB, meaning Automatic).
func insertAccount(tx *sql.Tx, name, passwordHash string, admin bool, now time.Time) (int64, error) {
	res, err := tx.Exec(`INSERT INTO accounts (username, password_hash, admin, created_at, language, region) VALUES (?, ?, ?, ?, NULL, NULL)`, name, passwordHash, admin, now)
	if err != nil {
		if isUniqueViolation(err) {
			return 0, ErrUsernameTaken
		}
		return 0, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return 0, err
	}
	// The account owns every space with no owner (doc/spaces.md, "Open
	// instance"): only the open instance's space has none, since a space
	// keeps an owner once it has one.
	_, err = tx.Exec(`INSERT INTO memberships (space_id, account_id, role, created_at)
		SELECT s.id, ?, 'owner', ? FROM spaces s
		WHERE NOT EXISTS (SELECT 1 FROM memberships m WHERE m.space_id = s.id AND m.role = 'owner')`, id, now)
	return id, err
}

// AccountSummary is an account as an admin sees it in the list.
type AccountSummary struct {
	Account
	LastSeenAt   *time.Time
	PasswordSet  bool
	SecondFactor bool
}

// ListAccounts returns every account, by username, with whether each has a
// second factor on.
func ListAccounts(db *sql.DB) ([]AccountSummary, error) {
	rows, err := db.Query(`
		SELECT ` + accountColumns + `, last_seen_at, password_hash <> '',
			EXISTS (SELECT 1 FROM second_factors f WHERE f.account_id = accounts.id AND f.confirmed_at IS NOT NULL)
		FROM accounts ORDER BY username`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []AccountSummary{}
	for rows.Next() {
		var s AccountSummary
		var seen sql.NullTime
		if err := rows.Scan(append(accountDest(&s.Account), &seen, &s.PasswordSet, &s.SecondFactor)...); err != nil {
			return nil, err
		}
		if seen.Valid {
			t := seen.Time.UTC()
			s.LastSeenAt = &t
		}
		list = append(list, s)
	}
	return list, rows.Err()
}

// ErrLastAdmin says a change would leave the instance with no admin.
var ErrLastAdmin = apierror.New(generated.ErrorCodeLastAdmin, "The instance needs at least one admin.", nil)

// requireAnAdminRemains is the last step of a change that can remove an admin:
// it fails if the change, as the transaction sees it, left none. Every such
// change starts with a write, which takes SQLite's write lock, so that the
// check sees the state the other writers left and two admins changing each
// other at once cannot both pass.
func requireAnAdminRemains(tx *sql.Tx) error {
	var admins int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM accounts WHERE admin = 1`).Scan(&admins); err != nil {
		return err
	}
	if admins == 0 {
		return ErrLastAdmin
	}
	return nil
}

// SetAccountAdmin makes the account an admin, or removes its flag. It returns
// ErrAccountNotFound for an unknown username and ErrLastAdmin when the change
// would leave no admin, in which case nothing changes.
func SetAccountAdmin(db *sql.DB, username string, admin bool) error {
	name, err := accounts.NormalizeUsername(username)
	if err != nil {
		return ErrAccountNotFound
	}
	return InTx(db, func(tx *sql.Tx) error {
		res, err := tx.Exec(`UPDATE accounts SET admin = ? WHERE username = ?`, admin, name)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil {
			return err
		} else if n == 0 {
			return ErrAccountNotFound
		}
		return requireAnAdminRemains(tx)
	})
}

// ErrLastOwnerOfSpace says removing an account would leave a space with no
// owner (doc/spaces.md, "Removing an account").
var ErrLastOwnerOfSpace = apierror.New(generated.ErrorCodeLastOwnerOfSpace, "This account is the last owner of a space.", nil)

// DeleteAccount removes an account, with its sessions, its set-password
// link and its memberships (foreign keys are not enforced, so the code does
// it). The admin's invites it created stay valid; its invites into a space
// stop working, since their creator owns it no more. It returns
// ErrAccountNotFound for an unknown username, ErrLastAdmin when the removal
// would leave no admin and ErrLastOwnerOfSpace when it would leave a space with
// no owner, in which cases nothing changes.
func DeleteAccount(db *sql.DB, username string) error {
	name, err := accounts.NormalizeUsername(username)
	if err != nil {
		return ErrAccountNotFound
	}
	return InTx(db, func(tx *sql.Tx) error {
		// Writes first, so the transaction holds the write lock before it
		// counts the admins and the owners that remain.
		if _, err := tx.Exec(`DELETE FROM sessions WHERE account_id = (SELECT id FROM accounts WHERE username = ?)`, name); err != nil {
			return err
		}
		owned, err := queryIDs(tx, `SELECT space_id FROM memberships WHERE role = 'owner'
			AND account_id = (SELECT id FROM accounts WHERE username = ?)`, name)
		if err != nil {
			return err
		}
		var accountID int64
		if err := tx.QueryRow(`SELECT id FROM accounts WHERE username = ?`, name).Scan(&accountID); err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if err := deleteAccessTokens(tx, accountID); err != nil {
			return err
		}
		for _, table := range []string{"password_links", "memberships", "second_factors", "recovery_codes"} {
			if _, err := tx.Exec(`DELETE FROM `+table+` WHERE account_id = (SELECT id FROM accounts WHERE username = ?)`, name); err != nil {
				return err
			}
		}
		res, err := tx.Exec(`DELETE FROM accounts WHERE username = ?`, name)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil {
			return err
		} else if n == 0 {
			return ErrAccountNotFound
		}
		if err := requireAnAdminRemains(tx); err != nil {
			return err
		}
		for _, spaceID := range owned {
			if err := requireAnOwnerRemains(tx, int64(spaceID)); errors.Is(err, ErrLastOwner) {
				return ErrLastOwnerOfSpace
			} else if err != nil {
				return err
			}
		}
		return nil
	})
}

// SetAccountLocale updates the language and/or region of an account. Both
// can be empty strings (which are stored as NULL, meaning Automatic). The
// update is atomic: if it fails, nothing changes. It returns the account
// with the updated values.
func SetAccountLocale(db *sql.DB, accountID int64, language, region string) (Account, error) {
	var acc Account
	err := InTx(db, func(tx *sql.Tx) error {
		// Read the current account to return it
		if err := tx.QueryRow(`SELECT `+accountColumns+` FROM accounts WHERE id = ?`, accountID).
			Scan(accountDest(&acc)...); err != nil {
			return err
		}
		// Update both fields in one statement
		args := []any{}
		setClause := ""
		if language != "" {
			setClause += `language = ?, `
			args = append(args, language)
		} else {
			setClause += `language = NULL, `
		}
		if region != "" {
			setClause += `region = ?`
			args = append(args, region)
		} else {
			setClause += `region = NULL`
		}
		args = append(args, accountID)
		_, err := tx.Exec(`UPDATE accounts SET `+setClause+` WHERE id = ?`, args...)
		if err != nil {
			return err
		}
		// Re-read to get the updated values
		if err := tx.QueryRow(`SELECT `+accountColumns+` FROM accounts WHERE id = ?`, accountID).
			Scan(accountDest(&acc)...); err != nil {
			return err
		}
		return nil
	})
	return acc, err
}

// SetAccountLocaleWithPresence updates the language and/or region of an account
// with presence awareness. If languageSet is true, languageVal is used (nil means clear).
// If languageSet is false, the language column is not updated (preserves current value).
// Same for regionSet and regionVal. The update is atomic: if it fails, nothing changes.
// It returns the account with the updated values.
func SetAccountLocaleWithPresence(db *sql.DB, accountID int64, languageVal *string, languageSet bool, regionVal *string, regionSet bool) (Account, error) {
	var acc Account
	err := InTx(db, func(tx *sql.Tx) error {
		// Build SET clause only for fields that are present
		args := []any{}
		parts := []string{}
		if languageSet {
			if languageVal != nil {
				parts = append(parts, `language = ?`)
				args = append(args, *languageVal)
			} else {
				parts = append(parts, `language = NULL`)
			}
		}
		if regionSet {
			if regionVal != nil {
				parts = append(parts, `region = ?`)
				args = append(args, *regionVal)
			} else {
				parts = append(parts, `region = NULL`)
			}
		}
		// If no fields to update, just read and return
		if len(parts) == 0 {
			if err := tx.QueryRow(`SELECT `+accountColumns+` FROM accounts WHERE id = ?`, accountID).
				Scan(accountDest(&acc)...); err != nil {
				return err
			}
			return nil
		}
		setClause := parts[0]
		for i := 1; i < len(parts); i++ {
			setClause += ", " + parts[i]
		}
		args = append(args, accountID)
		_, err := tx.Exec(`UPDATE accounts SET `+setClause+` WHERE id = ?`, args...)
		if err != nil {
			return err
		}
		// Re-read to get the updated values
		if err := tx.QueryRow(`SELECT `+accountColumns+` FROM accounts WHERE id = ?`, accountID).
			Scan(accountDest(&acc)...); err != nil {
			return err
		}
		return nil
	})
	return acc, err
}
