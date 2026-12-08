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
	err = InTx(db, func(tx *sql.Tx) error {
		res, err := tx.Exec(
			`INSERT INTO invites (token_hash, created_by, space_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`,
			hash, createdBy, spaceID, now, expiresAt,
		)
		if err != nil {
			return err
		}
		if id, err = res.LastInsertId(); err != nil {
			return err
		}
		if spaceID == nil {
			return nil
		}
		return requireSpaceExists(tx, *spaceID)
	})
	if err != nil {
		return 0, "", time.Time{}, err
	}
	return id, token, expiresAt, nil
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

// FoundInvite is a pending invite that works: Space is the space it is into,
// nil for the admin's.
type FoundInvite struct {
	ID    int64
	Space *Space
}

// GetPendingInvite returns the invite with this id if it is pending and works
// (see FindInvite), ErrInviteInvalid otherwise.
func GetPendingInvite(db *sql.DB, id int64, now time.Time) (FoundInvite, error) {
	var found FoundInvite
	var spaceID sql.NullInt64
	var slug, name sql.NullString
	err := db.QueryRow(`
		SELECT i.id, i.space_id, s.slug, s.name
		FROM invites i LEFT JOIN spaces s ON s.id = i.space_id
		WHERE i.id = ? AND i.expires_at > ? AND `+inviteCreatorOwns("i"), id, now.UTC().Truncate(time.Second)).Scan(&found.ID, &spaceID, &slug, &name)
	if errors.Is(err, sql.ErrNoRows) {
		return FoundInvite{}, ErrInviteInvalid
	}
	if spaceID.Valid {
		found.Space = &Space{ID: spaceID.Int64, Slug: slug.String, Name: name.String}
	}
	return found, err
}

// FindInvite looks an invite up by the token the client sent, without using
// it. ok is false for a token that names no invite, an expired one, or an
// invite into a space whose creator is no longer an owner of it.
func FindInvite(db *sql.DB, token string, now time.Time) (found FoundInvite, ok bool, err error) {
	hash := accounts.HashToken(token)
	if hash == "" {
		return FoundInvite{}, false, nil
	}
	var spaceID sql.NullInt64
	var slug, name sql.NullString
	err = db.QueryRow(`
		SELECT i.id, i.space_id, s.slug, s.name
		FROM invites i LEFT JOIN spaces s ON s.id = i.space_id
		WHERE i.token_hash = ? AND i.expires_at > ? AND `+inviteCreatorOwns("i"), hash, now.UTC().Truncate(time.Second)).Scan(&found.ID, &spaceID, &slug, &name)
	if errors.Is(err, sql.ErrNoRows) {
		return FoundInvite{}, false, nil
	}
	if err != nil {
		return FoundInvite{}, false, err
	}
	if spaceID.Valid {
		found.Space = &Space{ID: spaceID.Int64, Slug: slug.String, Name: name.String}
	}
	return found, true, nil
}

// useUpInvite deletes the pending invite that works, in the transaction, and
// returns the space it was into (0 for the admin's). It returns
// ErrInviteInvalid if there is no such invite any more.
func useUpInvite(tx *sql.Tx, inviteID int64, now time.Time) (spaceID int64, err error) {
	var space sql.NullInt64
	err = tx.QueryRow(`DELETE FROM invites WHERE id = ? AND expires_at > ? AND `+inviteCreatorOwns("invites")+` RETURNING space_id`,
		inviteID, now).Scan(&space)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrInviteInvalid
	}
	return space.Int64, err
}

// UseInvite uses an invite up: it creates the account (not an admin) with its
// password hash, makes it a member of the space the invite is into, if any,
// ends the session the browser already had (endSessionID, 0 for none) and
// signs in a new one, whose token it returns, all or nothing. It returns
// ErrInviteInvalid if the invite was used or cancelled since it was found, or
// its creator stopped being an owner, and ErrUsernameTaken if the username is
// taken, in which case the invite stays valid.
func UseInvite(db *sql.DB, inviteID int64, username, passwordHash string, endSessionID int64, now time.Time) (token string, expiresAt time.Time, err error) {
	name, err := accounts.NormalizeUsername(username)
	if err != nil {
		return "", time.Time{}, err
	}
	now = now.UTC().Truncate(time.Second)
	err = InTx(db, func(tx *sql.Tx) error {
		spaceID, err := useUpInvite(tx, inviteID, now)
		if err != nil {
			return err
		}
		id, err := insertAccount(tx, name, passwordHash, false, now)
		if err != nil {
			return err
		}
		if spaceID != 0 {
			if _, err := tx.Exec(`INSERT INTO memberships (space_id, account_id, role, created_at) VALUES (?, ?, 'member', ?)
				ON CONFLICT (space_id, account_id) DO NOTHING`, spaceID, id, now); err != nil {
				return err
			}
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

// ErrAlreadyMember says the account joining a space is already in it.
var ErrAlreadyMember = errors.New("already a member of the space")

// JoinInvite uses an invite into a space up for an account that exists: it
// makes the account a member (never an owner) and returns the space, all or
// nothing. It returns ErrInviteInvalid if the invite was used or cancelled
// since it was found, its creator stopped being an owner, or it is the admin's
// (which creates an account), and ErrAlreadyMember if the account is already
// in the space; in both cases the invite stays valid.
func JoinInvite(db *sql.DB, inviteID, accountID int64, now time.Time) (MemberSpace, error) {
	now = now.UTC().Truncate(time.Second)
	out := MemberSpace{Role: RoleMember}
	err := InTx(db, func(tx *sql.Tx) error {
		spaceID, err := useUpInvite(tx, inviteID, now)
		if err != nil {
			return err
		}
		if spaceID == 0 {
			return ErrInviteInvalid
		}
		res, err := tx.Exec(`INSERT INTO memberships (space_id, account_id, role, created_at) VALUES (?, ?, 'member', ?)
			ON CONFLICT (space_id, account_id) DO NOTHING`, spaceID, accountID, now)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil {
			return err
		} else if n == 0 {
			return ErrAlreadyMember
		}
		return tx.QueryRow(`SELECT id, slug, name FROM spaces WHERE id = ?`, spaceID).Scan(&out.ID, &out.Slug, &out.Name)
	})
	return out, err
}

// DeleteExpiredInvites removes the invites that have ended; the server does
// so at startup, with the sessions and the set-password links.
func DeleteExpiredInvites(db *sql.DB, now time.Time) error {
	_, err := db.Exec(`DELETE FROM invites WHERE expires_at <= ?`, now.UTC().Truncate(time.Second))
	return err
}
