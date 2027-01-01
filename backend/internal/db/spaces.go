package db

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/spaces"
)

// The roles of a member (doc/spaces.md).
const (
	RoleOwner  = "owner"
	RoleMember = "member"
)

var (
	ErrSpaceNotFound = errors.New("Space not found")
	ErrSlugTaken     = apierror.New(generated.ErrorCodeSpaceAddressTaken, "This address is taken.", nil)
	ErrLastOwner     = apierror.New(generated.ErrorCodeLastOwner, "A space needs at least one owner.", nil)
	// ErrNotMember says the account is not in the space, or does not exist.
	ErrNotMember = errors.New("not a member of the space")
)

// Space is a row of the spaces table.
type Space struct {
	ID      int64
	Slug    string
	Name    string
	Drawing string
}

// MemberSpace is a space with the role of the account that looked it up.
type MemberSpace struct {
	Space
	Role string
}

// ListSpaces returns the spaces the account is a member of, by name.
func ListSpaces(db *sql.DB, accountID int64) ([]MemberSpace, error) {
	rows, err := db.Query(`
		SELECT s.id, s.slug, s.name, s.drawing, m.role
		FROM memberships m JOIN spaces s ON s.id = m.space_id
		WHERE m.account_id = ?
		ORDER BY s.name COLLATE NOCASE, s.name, s.slug`, accountID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []MemberSpace{}
	for rows.Next() {
		var s MemberSpace
		if err := rows.Scan(&s.ID, &s.Slug, &s.Name, &s.Drawing, &s.Role); err != nil {
			return nil, err
		}
		list = append(list, s)
	}
	return list, rows.Err()
}

// OpenInstanceSpace is the one space of an open instance: the first.
func OpenInstanceSpace(db *sql.DB) (Space, error) {
	var s Space
	err := db.QueryRow(`SELECT id, slug, name, drawing FROM spaces ORDER BY id LIMIT 1`).Scan(&s.ID, &s.Slug, &s.Name, &s.Drawing)
	if errors.Is(err, sql.ErrNoRows) {
		return Space{}, ErrSpaceNotFound
	}
	return s, err
}

// FindMemberSpace returns the space with this slug if the account is a member
// of it, and ErrSpaceNotFound otherwise: a space that is not the account's
// looks the same as one that does not exist.
func FindMemberSpace(db *sql.DB, accountID int64, slug string) (MemberSpace, error) {
	var s MemberSpace
	err := db.QueryRow(`
		SELECT s.id, s.slug, s.name, s.drawing, m.role
		FROM spaces s JOIN memberships m ON m.space_id = s.id
		WHERE s.slug = ? AND m.account_id = ?`, slug, accountID).Scan(&s.ID, &s.Slug, &s.Name, &s.Drawing, &s.Role)
	if errors.Is(err, sql.ErrNoRows) {
		return MemberSpace{}, ErrSpaceNotFound
	}
	return s, err
}

// CreateSpace creates a space with a slug made from the name and the drawing
// given (the caller has validated both), and makes the account its owner, in
// one transaction. A taken slug gets -2, -3 and so on.
func CreateSpace(db *sql.DB, accountID int64, name, drawing string, now time.Time) (MemberSpace, error) {
	now = now.UTC()
	base := spaces.SlugFromName(name)
	out := MemberSpace{Role: RoleOwner}
	err := InTx(db, func(tx *sql.Tx) error {
		slug := base
		for n := 2; ; n++ {
			res, err := tx.Exec(`INSERT INTO spaces (slug, name, drawing, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`, slug, name, drawing, now, now)
			if err == nil {
				id, err := res.LastInsertId()
				if err != nil {
					return err
				}
				out.Space = Space{ID: id, Slug: slug, Name: name, Drawing: drawing}
				break
			}
			if !isUniqueViolation(err) {
				return err
			}
			slug = spaces.WithSuffix(base, n)
		}
		_, err := tx.Exec(`INSERT INTO memberships (space_id, account_id, role, created_at) VALUES (?, ?, 'owner', ?)`, out.ID, accountID, now)
		return err
	})
	return out, err
}

func isUniqueViolation(err error) bool {
	return strings.Contains(err.Error(), "UNIQUE constraint failed")
}

// UpdateSpace sets the name, the slug and the drawing of a space (all
// already validated). It returns ErrSlugTaken when another space has the
// slug, changing nothing.
func UpdateSpace(db *sql.DB, id int64, name, slug, drawing string, now time.Time) error {
	_, err := db.Exec(`UPDATE spaces SET name = ?, slug = ?, drawing = ?, updated_at = ? WHERE id = ?`, name, slug, drawing, now.UTC(), id)
	if err != nil && isUniqueViolation(err) {
		return ErrSlugTaken
	}
	return err
}

// Member is an account in a space.
type Member struct {
	Username string
	Role     string
}

// ListMembers returns the members of a space, owners first, then by username.
func ListMembers(db *sql.DB, spaceID int64) ([]Member, error) {
	rows, err := db.Query(`
		SELECT a.username, m.role
		FROM memberships m JOIN accounts a ON a.id = m.account_id
		WHERE m.space_id = ?
		ORDER BY m.role = 'owner' DESC, a.username`, spaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []Member{}
	for rows.Next() {
		var m Member
		if err := rows.Scan(&m.Username, &m.Role); err != nil {
			return nil, err
		}
		list = append(list, m)
	}
	return list, rows.Err()
}

// requireAnOwnerRemains is the last step of a change that can leave a space
// with no owner: it fails if the change, as the transaction sees it, left
// none. Every such change starts with a write, which takes SQLite's write
// lock, so that the check sees the state the other writers left and two
// owners changing each other at once cannot both pass.
func requireAnOwnerRemains(tx *sql.Tx, spaceID int64) error {
	var owners int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM memberships WHERE space_id = ? AND role = 'owner'`, spaceID).Scan(&owners); err != nil {
		return err
	}
	if owners == 0 {
		return ErrLastOwner
	}
	return nil
}

// memberChange runs a write on one membership of a space (the account is
// named by its normalized username), then checks the space still has an
// owner, in one transaction. ErrNotMember when the write touched no row,
// ErrLastOwner when the change would leave no owner: nothing changes.
func memberChange(db *sql.DB, spaceID int64, query string, args ...any) error {
	return InTx(db, func(tx *sql.Tx) error { return memberChangeTx(tx, spaceID, query, args...) })
}

// memberChangeTx is memberChange inside a transaction.
func memberChangeTx(tx *sql.Tx, spaceID int64, query string, args ...any) error {
	res, err := tx.Exec(query, args...)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil {
		return err
	} else if n == 0 {
		return ErrNotMember
	}
	return requireAnOwnerRemains(tx, spaceID)
}

// SetMemberRole makes the account an owner or a member of the space.
func SetMemberRole(db *sql.DB, spaceID int64, username, role string) error {
	return memberChange(db, spaceID,
		`UPDATE memberships SET role = ? WHERE space_id = ? AND account_id = (SELECT id FROM accounts WHERE username = ?)`,
		role, spaceID, username)
}

// RemoveMember removes the account from the space.
func RemoveMember(db *sql.DB, spaceID int64, username string) error {
	return InTx(db, func(tx *sql.Tx) error {
		// The space leaves the member's access tokens for good: joining again
		// does not give it back.
		if _, err := tx.Exec(`DELETE FROM access_token_spaces WHERE space_id = ? AND token_id IN
			(SELECT t.id FROM access_tokens t JOIN accounts a ON a.id = t.account_id WHERE a.username = ?)`, spaceID, username); err != nil {
			return err
		}
		return memberChangeTx(tx, spaceID,
			`DELETE FROM memberships WHERE space_id = ? AND account_id = (SELECT id FROM accounts WHERE username = ?)`,
			spaceID, username)
	})
}

// IsMember reports whether the account is a member of the space.
func IsMember(db *sql.DB, accountID, spaceID int64) (bool, error) {
	var found int
	err := db.QueryRow(`SELECT 1 FROM memberships WHERE space_id = ? AND account_id = ?`, spaceID, accountID).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}
