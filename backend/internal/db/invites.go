package db

import (
	"database/sql"
	"errors"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/accounts"
)

// InviteValidity is how long an invite works.
const InviteValidity = 7 * 24 * time.Hour

// ErrInviteInvalid says an invite is expired, used or cancelled.
var ErrInviteInvalid = errors.New("this invite has expired or was already used")

// CreateInvite stores a new invite made by the account and returns its id and
// its token, which is stored only as a hash.
func CreateInvite(db *sql.DB, createdBy int64, now time.Time) (id int64, token string, expiresAt time.Time, err error) {
	return createInvite(db, createdBy, nil, now)
}

// CreateSpaceInvite stores a new invite into the space, made by one of its
// owners (the caller has checked): it works only while the creator is an
// owner of the space.
func CreateSpaceInvite(db *sql.DB, createdBy, spaceID int64, now time.Time) (id int64, token string, expiresAt time.Time, err error) {
	return createInvite(db, createdBy, &spaceID, now)
}

func createInvite(db *sql.DB, createdBy int64, spaceID *int64, now time.Time) (id int64, token string, expiresAt time.Time, err error) {
	token, hash, err := accounts.NewToken()
	if err != nil {
		return 0, "", time.Time{}, err
	}
	now = now.UTC().Truncate(time.Second)
	expiresAt = now.Add(InviteValidity)
	res, err := db.Exec(
		`INSERT INTO invites (token_hash, created_by, space_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`,
		hash, createdBy, spaceID, now, expiresAt,
	)
	if err != nil {
		return 0, "", time.Time{}, err
	}
	id, err = res.LastInsertId()
	return id, token, expiresAt, err
}

// InviteSummary is a pending invite as an admin sees it in the list.
type InviteSummary struct {
	ID int64
	// CreatedBy is the creator's username, or nil once that account is removed.
	CreatedBy *string
	CreatedAt time.Time
	ExpiresAt time.Time
}

// ListInvites returns the admin's pending invites, the ones into no space (not
// used, not cancelled, not expired), oldest first.
func ListInvites(db *sql.DB, now time.Time) ([]InviteSummary, error) {
	return listInvites(db, `i.space_id IS NULL`, now)
}

// ListSpaceInvites returns the pending invites into the space that work:
// those whose creator is still one of its owners (doc/spaces.md), oldest
// first.
func ListSpaceInvites(db *sql.DB, spaceID int64, now time.Time) ([]InviteSummary, error) {
	return listInvites(db, `i.space_id = ? AND `+inviteCreatorOwns("i"), now, spaceID)
}

// inviteCreatorOwns is the condition that an invite into a space works: its
// creator is an owner of that space. It holds for the admin's invites too
// (into no space). alias names the invites table in the query.
func inviteCreatorOwns(alias string) string {
	return `(` + alias + `.space_id IS NULL OR EXISTS (
		SELECT 1 FROM memberships m
		WHERE m.space_id = ` + alias + `.space_id AND m.account_id = ` + alias + `.created_by AND m.role = 'owner'))`
}

func listInvites(db *sql.DB, where string, now time.Time, args ...any) ([]InviteSummary, error) {
	rows, err := db.Query(`
		SELECT i.id, a.username, i.created_at, i.expires_at
		FROM invites i LEFT JOIN accounts a ON a.id = i.created_by
		WHERE i.expires_at > ? AND `+where+`
		ORDER BY i.id`, append([]any{now.UTC().Truncate(time.Second)}, args...)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []InviteSummary{}
	for rows.Next() {
		var s InviteSummary
		var by sql.NullString
		if err := rows.Scan(&s.ID, &by, &s.CreatedAt, &s.ExpiresAt); err != nil {
			return nil, err
		}
		if by.Valid {
			s.CreatedBy = &by.String
		}
		list = append(list, s)
	}
	return list, rows.Err()
}

// CancelInvite deletes a pending invite. It returns ErrInviteInvalid when
// there is none with that id (unknown, used, cancelled or expired).
func CancelInvite(db *sql.DB, id int64, now time.Time) error {
	res, err := db.Exec(`DELETE FROM invites WHERE id = ? AND expires_at > ?`, id, now.UTC().Truncate(time.Second))
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil {
		return err
	} else if n == 0 {
		return ErrInviteInvalid
	}
	return nil
}

// FindInvite looks an invite up by the token the client sent, without using
// it, and returns its id. ok is false for a token that names no invite, or an
// expired one.
func FindInvite(db *sql.DB, token string, now time.Time) (id int64, ok bool, err error) {
	hash := accounts.HashToken(token)
	if hash == "" {
		return 0, false, nil
	}
	err = db.QueryRow(`SELECT id FROM invites WHERE token_hash = ? AND expires_at > ?`, hash, now.UTC().Truncate(time.Second)).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, false, nil
	}
	return id, err == nil, err
}

// UseInvite uses an invite up: it creates the account (not an admin) with its
// password hash, ends the session the browser already had (endSessionID, 0
// for none) and signs in a new one, whose token it returns, all or nothing.
// It returns ErrInviteInvalid if the invite was used or cancelled since it was
// found, and ErrUsernameTaken if the username is taken, in which case the
// invite stays valid.
func UseInvite(db *sql.DB, inviteID int64, username, passwordHash string, endSessionID int64, now time.Time) (token string, expiresAt time.Time, err error) {
	name, err := accounts.NormalizeUsername(username)
	if err != nil {
		return "", time.Time{}, err
	}
	now = now.UTC().Truncate(time.Second)
	err = InTx(db, func(tx *sql.Tx) error {
		res, err := tx.Exec(`DELETE FROM invites WHERE id = ? AND expires_at > ?`, inviteID, now)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil {
			return err
		} else if n == 0 {
			return ErrInviteInvalid
		}
		id, err := insertAccount(tx, name, passwordHash, false, now)
		if err != nil {
			return err
		}
		if endSessionID != 0 {
			if _, err := tx.Exec(`DELETE FROM sessions WHERE id = ?`, endSessionID); err != nil {
				return err
			}
		}
		token, expiresAt, err = CreateSession(tx, id, now)
		return err
	})
	return token, expiresAt, err
}

// DeleteExpiredInvites removes the invites that have ended; the server does
// so at startup, with the sessions and the set-password links.
func DeleteExpiredInvites(db *sql.DB, now time.Time) error {
	_, err := db.Exec(`DELETE FROM invites WHERE expires_at <= ?`, now.UTC().Truncate(time.Second))
	return err
}
