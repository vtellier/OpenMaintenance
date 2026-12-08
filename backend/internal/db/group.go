package db

import (
	"database/sql"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

const groupSelect = `SELECT g.id, g.name, g.icon, g.created_at, g.updated_at, g.space_id, COALESCE(s.slug, '')
	FROM groups g LEFT JOIN spaces s ON s.id = g.space_id`

// ListGroups returns the groups of a space, in no particular order: clients
// sort them.
func ListGroups(db *sql.DB, spaceID int64) ([]models.Group, error) {
	rows, err := db.Query(groupSelect+` WHERE g.space_id = ?`, spaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	groups := make([]models.Group, 0)
	for rows.Next() {
		var g models.Group
		if err := rows.Scan(&g.ID, &g.Name, &g.Icon, &g.CreatedAt, &g.UpdatedAt, &g.SpaceID, &g.Space); err != nil {
			return nil, err
		}
		groups = append(groups, g)
	}
	return groups, rows.Err()
}

// DefaultGroupIcon is the emoji used when a group has no custom icon.
const DefaultGroupIcon = "🗂️"

// CreateGroup inserts a group as given into the space; the handler checks its
// name first.
func CreateGroup(db *sql.DB, space Space, g *models.Group) error {
	g.CreatedAt = time.Now()
	g.UpdatedAt = g.CreatedAt
	if g.Icon == "" {
		g.Icon = DefaultGroupIcon
	}
	var id int64
	err := InTx(db, func(tx *sql.Tx) error {
		res, err := tx.Exec(
			`INSERT INTO groups (name, icon, created_at, updated_at, space_id) VALUES (?, ?, ?, ?, ?)`,
			g.Name, g.Icon, g.CreatedAt, g.UpdatedAt, space.ID,
		)
		if err != nil {
			return err
		}
		id, _ = res.LastInsertId()
		return requireSpaceExists(tx, space.ID)
	})
	if err != nil {
		return err
	}
	g.ID = int(id)
	g.SpaceID = space.ID
	g.Space = space.Slug
	return nil
}

func GetGroup(db *sql.DB, id int) (*models.Group, error) {
	g := &models.Group{}
	err := db.QueryRow(groupSelect+` WHERE g.id = ?`, id).
		Scan(&g.ID, &g.Name, &g.Icon, &g.CreatedAt, &g.UpdatedAt, &g.SpaceID, &g.Space)
	if err != nil {
		return nil, err
	}
	return g, nil
}

// UpdateGroup writes a group's name and icon; the handler checks the name.
func UpdateGroup(db *sql.DB, g *models.Group) error {
	g.UpdatedAt = time.Now()
	if g.Icon == "" {
		g.Icon = DefaultGroupIcon
	}
	_, err := db.Exec(`UPDATE groups SET name = ?, icon = ?, updated_at = ? WHERE id = ?`,
		g.Name, g.Icon, g.UpdatedAt, g.ID)
	return err
}

// DeleteGroup removes a group and ungroups its equipments, in one
// transaction. The equipments themselves, their tasks and interventions are
// kept. It returns sql.ErrNoRows when there is no such group.
func DeleteGroup(db *sql.DB, id int) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`UPDATE equipments SET group_id = NULL WHERE group_id = ?`, id); err != nil {
		return err
	}
	res, err := tx.Exec(`DELETE FROM groups WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil {
		return err
	} else if n == 0 {
		return sql.ErrNoRows
	}
	return tx.Commit()
}
