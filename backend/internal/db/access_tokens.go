package db

import (
	"database/sql"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/accounts"
	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// Access tokens (doc/mcp.md): what an AI agent presents at /mcp. Foreign keys
// are not enforced, so whatever removes a token, an account, a membership or a
// space removes the rows that hang off it.

// TokenPrefix starts every access token, so that one is recognised for what
// it is.
const TokenPrefix = "omt_"

// MaxAccessTokens is the most an account has, ended ones included.
const MaxAccessTokens = 20

var (
	ErrTooManyTokens = apierror.New(generated.ErrorCodeTooManyTokens,
		fmt.Sprintf("You have %d access tokens already: revoke one first.", MaxAccessTokens), apierror.Params{"max": MaxAccessTokens})
	ErrTokenNotFound   = apierror.New(generated.ErrorCodeTokenNotFound, "Access token not found", nil)
	ErrPasswordChanged = apierror.New(generated.ErrorCodePasswordChanged, "Your password changed meanwhile: try again.", nil)
)

// TokenSpace is a space an access token reaches.
type TokenSpace struct {
	Slug, Name string
}

// AccessToken is a token as its account sees it: never the token itself.
type AccessToken struct {
	ID         int
	Name       string
	Level      string
	Spaces     []TokenSpace
	CreatedAt  time.Time
	ExpiresAt  *time.Time
	LastUsedOn *string
}

// NewAccessToken is what creating one needs. PasswordHash is the stored hash
// the current password was checked against.
type NewAccessToken struct {
	AccountID    int64
	PasswordHash string
	Name         string
	Level        string
	Slugs        []string
	ExpiresAt    *time.Time
}

// CreateAccessToken stores a token, hashed, and returns it: the only time it
// is seen. ErrTooManyTokens at the cap, ErrSpaceNotFound for a slug that is
// not one of the account's spaces, ErrPasswordChanged when the password is no
// longer the one checked: a change ends the tokens, so none must slip in
// behind it.
func CreateAccessToken(db *sql.DB, in NewAccessToken, now time.Time) (string, AccessToken, error) {
	raw, hash, err := accounts.NewToken()
	if err != nil {
		return "", AccessToken{}, err
	}
	now = now.UTC().Truncate(time.Second)
	slugs := slices.Compact(slices.Sorted(slices.Values(in.Slugs)))
	var id int64
	err = InTx(db, func(tx *sql.Tx) error {
		// The write first: it takes the write lock, so that what is checked
		// below cannot change before the commit.
		res, err := tx.Exec(`INSERT INTO access_tokens (account_id, name, token_hash, level, created_at, expires_at)
			VALUES (?, ?, ?, ?, ?, ?)`, in.AccountID, in.Name, hash, in.Level, now, in.ExpiresAt)
		if err != nil {
			return err
		}
		if id, err = res.LastInsertId(); err != nil {
			return err
		}
		var current string
		if err := tx.QueryRow(`SELECT password_hash FROM accounts WHERE id = ?`, in.AccountID).Scan(&current); errors.Is(err, sql.ErrNoRows) || (err == nil && current != in.PasswordHash) {
			return ErrPasswordChanged
		} else if err != nil {
			return err
		}
		var count int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM access_tokens WHERE account_id = ?`, in.AccountID).Scan(&count); err != nil {
			return err
		}
		if count > MaxAccessTokens {
			return ErrTooManyTokens
		}
		for _, slug := range slugs {
			res, err := tx.Exec(`INSERT INTO access_token_spaces (token_id, space_id)
				SELECT ?, s.id FROM spaces s JOIN memberships m ON m.space_id = s.id
				WHERE s.slug = ? AND m.account_id = ?`, id, slug, in.AccountID)
			if err != nil {
				return err
			}
			if n, err := res.RowsAffected(); err != nil {
				return err
			} else if n == 0 {
				return ErrSpaceNotFound
			}
		}
		return nil
	})
	if err != nil {
		return "", AccessToken{}, err
	}
	list, err := ListAccessTokens(db, in.AccountID)
	if err != nil {
		return "", AccessToken{}, err
	}
	for _, t := range list {
		if t.ID == int(id) {
			return TokenPrefix + raw, t, nil
		}
	}
	return "", AccessToken{}, ErrTokenNotFound // revoked in between
}

// ListAccessTokens returns the account's tokens, oldest first, each with the
// spaces it still reaches.
func ListAccessTokens(db *sql.DB, accountID int64) ([]AccessToken, error) {
	rows, err := db.Query(`
		SELECT t.id, t.name, t.level, t.created_at, t.expires_at, t.last_used_on, s.slug, s.name
		FROM access_tokens t
		LEFT JOIN (access_token_spaces ts
			JOIN spaces s ON s.id = ts.space_id
			JOIN memberships m ON m.space_id = s.id) ON ts.token_id = t.id AND m.account_id = t.account_id
		WHERE t.account_id = ?
		ORDER BY t.id, s.name COLLATE NOCASE, s.name, s.slug`, accountID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []AccessToken{}
	for rows.Next() {
		var t AccessToken
		var expires sql.NullTime
		var used, slug, name sql.NullString
		if err := rows.Scan(&t.ID, &t.Name, &t.Level, &t.CreatedAt, &expires, &used, &slug, &name); err != nil {
			return nil, err
		}
		if len(list) == 0 || list[len(list)-1].ID != t.ID {
			t.Spaces = []TokenSpace{}
			t.CreatedAt = t.CreatedAt.UTC()
			if expires.Valid {
				end := expires.Time.UTC()
				t.ExpiresAt = &end
			}
			if used.Valid {
				t.LastUsedOn = &used.String
			}
			list = append(list, t)
		}
		if slug.Valid {
			last := &list[len(list)-1]
			last.Spaces = append(last.Spaces, TokenSpace{Slug: slug.String, Name: name.String})
		}
	}
	return list, rows.Err()
}

// DeleteAccessToken revokes one of the account's tokens. ErrTokenNotFound for
// any other.
func DeleteAccessToken(db *sql.DB, accountID int64, id int) error {
	return InTx(db, func(tx *sql.Tx) error {
		res, err := tx.Exec(`DELETE FROM access_tokens WHERE id = ? AND account_id = ?`, id, accountID)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil {
			return err
		} else if n == 0 {
			return ErrTokenNotFound
		}
		_, err = tx.Exec(`DELETE FROM access_token_spaces WHERE token_id = ?`, id)
		return err
	})
}

// deleteAccessTokens ends every token of an account.
func deleteAccessTokens(tx *sql.Tx, accountID int64) error {
	if _, err := tx.Exec(`DELETE FROM access_token_spaces WHERE token_id IN (SELECT id FROM access_tokens WHERE account_id = ?)`, accountID); err != nil {
		return err
	}
	_, err := tx.Exec(`DELETE FROM access_tokens WHERE account_id = ?`, accountID)
	return err
}

// TokenUse is a live token found for a request.
type TokenUse struct {
	ID      int64
	Name    string
	Account Account
	Level   string
	// SpaceIDs are the token's spaces that the account is still in.
	SpaceIDs   []int64
	lastUsedOn string
}

// FindAccessToken finds the live token a client sent. ok is false for a token
// that names none, or an ended one.
func FindAccessToken(db *sql.DB, token string, now time.Time) (use TokenUse, ok bool, err error) {
	raw, prefixed := strings.CutPrefix(token, TokenPrefix)
	hash := accounts.HashToken(raw)
	if !prefixed || hash == "" {
		return TokenUse{}, false, nil
	}
	var expires sql.NullTime
	var used sql.NullString
	err = db.QueryRow(`
		SELECT t.id, t.name, t.level, t.expires_at, t.last_used_on, a.id, a.username, a.admin, a.created_at, COALESCE(a.language, ''), COALESCE(a.region, '')
		FROM access_tokens t JOIN accounts a ON a.id = t.account_id
		WHERE t.token_hash = ?`, hash).
		Scan(append([]any{&use.ID, &use.Name, &use.Level, &expires, &used}, accountDest(&use.Account)...)...)
	if errors.Is(err, sql.ErrNoRows) {
		return TokenUse{}, false, nil
	}
	if err != nil {
		return TokenUse{}, false, err
	}
	if expires.Valid && !expires.Time.After(now.UTC()) {
		return TokenUse{}, false, nil
	}
	use.lastUsedOn = used.String
	rows, err := db.Query(`
		SELECT ts.space_id FROM access_token_spaces ts
		JOIN memberships m ON m.space_id = ts.space_id
		WHERE ts.token_id = ? AND m.account_id = ?`, use.ID, use.Account.ID)
	if err != nil {
		return TokenUse{}, false, err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return TokenUse{}, false, err
		}
		use.SpaceIDs = append(use.SpaceIDs, id)
	}
	return use, true, rows.Err()
}

// RecordTokenUse stores the day of a use, writing only when the day changes.
// It touches nothing of the account: a token is not the account being seen.
func RecordTokenUse(db *sql.DB, use TokenUse, now time.Time) error {
	day := now.UTC().Format(time.DateOnly)
	if use.lastUsedOn == day {
		return nil
	}
	_, err := db.Exec(`UPDATE access_tokens SET last_used_on = ? WHERE id = ?`, day, use.ID)
	return err
}
