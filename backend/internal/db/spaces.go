package db

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/spaces"
)

// The roles of a member (doc/spaces.md).
const (
	RoleOwner  = "owner"
	RoleMember = "member"
)

var (
	ErrSpaceNotFound = errors.New("Space not found")
	ErrSlugTaken     = errors.New("This address is taken.")
	ErrLastOwner     = errors.New("A space needs at least one owner.")
	// ErrNotMember says the account is not in the space, or does not exist.
	ErrNotMember = errors.New("not a member of the space")
)

// Space is a row of the spaces table.
type Space struct {
	ID   int64
	Slug string
	Name string
}

// MemberSpace is a space with the role of the account that looked it up.
type MemberSpace struct {
	Space
	Role string
}

// ListSpaces returns the spaces the account is a member of, by name.
func ListSpaces(db *sql.DB, accountID int64) ([]MemberSpace, error) {
	rows, err := db.Query(`
		SELECT s.id, s.slug, s.name, m.role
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
		if err := rows.Scan(&s.ID, &s.Slug, &s.Name, &s.Role); err != nil {
			return nil, err
		}
		list = append(list, s)
	}
	return list, rows.Err()
}

// OpenInstanceSpace is the one space of an open instance: the first.
func OpenInstanceSpace(db *sql.DB) (Space, error) {
	var s Space
	err := db.QueryRow(`SELECT id, slug, name FROM spaces ORDER BY id LIMIT 1`).Scan(&s.ID, &s.Slug, &s.Name)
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
		SELECT s.id, s.slug, s.name, m.role
		FROM spaces s JOIN memberships m ON m.space_id = s.id
		WHERE s.slug = ? AND m.account_id = ?`, slug, accountID).Scan(&s.ID, &s.Slug, &s.Name, &s.Role)
	if errors.Is(err, sql.ErrNoRows) {
		return MemberSpace{}, ErrSpaceNotFound
	}
	return s, err
}

// CreateSpace creates a space with a slug made from the name (the caller
// has validated it), and makes the account its owner, in one transaction.
// A taken slug gets -2, -3 and so on.
func CreateSpace(db *sql.DB, accountID int64, name string, now time.Time) (MemberSpace, error) {
	now = now.UTC()
	base := spaces.SlugFromName(name)
	out := MemberSpace{Role: RoleOwner}
	err := InTx(db, func(tx *sql.Tx) error {
		slug := base
		for n := 2; ; n++ {
			res, err := tx.Exec(`INSERT INTO spaces (slug, name, created_at, updated_at) VALUES (?, ?, ?, ?)`, slug, name, now, now)
			if err == nil {
				id, err := res.LastInsertId()
				if err != nil {
					return err
				}
				out.Space = Space{ID: id, Slug: slug, Name: name}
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

// UpdateSpace sets the name and the slug of a space (both already validated).
// It returns ErrSlugTaken when another space has the slug, changing nothing.
func UpdateSpace(db *sql.DB, id int64, name, slug string, now time.Time) error {
	_, err := db.Exec(`UPDATE spaces SET name = ?, slug = ?, updated_at = ? WHERE id = ?`, name, slug, now.UTC(), id)
	if err != nil && isUniqueViolation(err) {
		return ErrSlugTaken
	}
	return err
}
