package db

import (
	"database/sql"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

// DefaultEquipmentIcon is the emoji used when an equipment has no custom icon.
const DefaultEquipmentIcon = "🔧"

// CreateEquipment inserts an equipment as given into the space. Handlers pass
// metadata only: the hourmeter package records the first hour-meter reading.
// A group of another space is refused with ErrGroupNotInSpace, storing
// nothing.
func CreateEquipment(db *sql.DB, space Space, equipment *models.Equipment) error {
	equipment.CreatedAt = time.Now()
	equipment.UpdatedAt = time.Now()
	if equipment.Icon == "" {
		equipment.Icon = DefaultEquipmentIcon
	}

	var id int64
	err := InTx(db, func(tx *sql.Tx) error {
		result, err := tx.Exec(
			`INSERT INTO equipments (name, description, commissioned_at, decommissioned_at, icon, group_id, tracks_hours, hours, hours_updated_at, created_at, updated_at, space_id)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			equipment.Name,
			equipment.Description,
			equipment.CommissionedAt,
			equipment.DecommissionedAt,
			equipment.Icon,
			equipment.GroupID,
			equipment.TracksHours,
			equipment.Hours,
			equipment.HoursUpdatedAt,
			equipment.CreatedAt,
			equipment.UpdatedAt,
			space.ID,
		)
		if err != nil {
			return err
		}
		id, _ = result.LastInsertId()
		if err := requireSpaceExists(tx, space.ID); err != nil {
			return err
		}
		return requireGroupInSpace(tx, space.ID, equipment.GroupID)
	})
	if err != nil {
		return err
	}
	equipment.ID = int(id)
	equipment.SpaceID = space.ID
	equipment.Space = space.Slug
	return nil
}

// GetEquipment reads an equipment with its replacements, on its own or inside
// the caller's transaction.
func GetEquipment(db interface {
	rowQuerier
	querier
}, id int) (*models.Equipment, error) {
	return getEquipment(db, id)
}

// EquipmentSpaceID is the id of an equipment's space, sql.ErrNoRows when there
// is no such equipment. It reads on its own or inside the caller's transaction.
func EquipmentSpaceID(db rowQuerier, id int) (int64, error) {
	var spaceID int64
	err := db.QueryRow(`SELECT space_id FROM equipments WHERE id = ?`, id).Scan(&spaceID)
	return spaceID, err
}

// GetEquipmentTx is GetEquipment within the caller's transaction.
func GetEquipmentTx(tx *sql.Tx, id int) (*models.Equipment, error) {
	return getEquipment(tx, id)
}

// rowQuerier is satisfied by both *sql.DB and *sql.Tx, so a read can run on
// its own or as part of a transaction.
type rowQuerier interface {
	QueryRow(query string, args ...any) *sql.Row
}

// equipmentSelect reads an equipment with its space's slug.
const equipmentSelect = `SELECT e.id, e.name, e.description, e.commissioned_at, e.decommissioned_at, e.icon, e.group_id, e.tracks_hours, e.hours, e.hours_updated_at, e.created_at, e.updated_at, e.space_id, COALESCE(s.slug, '')
	FROM equipments e LEFT JOIN spaces s ON s.id = e.space_id`

func scanEquipment(row interface{ Scan(...any) error }) (*models.Equipment, error) {
	equipment := &models.Equipment{}
	var commissionedAt sql.NullString
	var decommissionedAt sql.NullString
	var icon sql.NullString
	var groupID sql.NullInt64
	var hours sql.NullFloat64
	var hoursUpdatedAt sql.NullTime
	err := row.Scan(
		&equipment.ID,
		&equipment.Name,
		&equipment.Description,
		&commissionedAt,
		&decommissionedAt,
		&icon,
		&groupID,
		&equipment.TracksHours,
		&hours,
		&hoursUpdatedAt,
		&equipment.CreatedAt,
		&equipment.UpdatedAt,
		&equipment.SpaceID,
		&equipment.Space,
	)
	if err != nil {
		return nil, err
	}
	if commissionedAt.Valid {
		equipment.CommissionedAt = &commissionedAt.String
	}
	if decommissionedAt.Valid {
		equipment.DecommissionedAt = &decommissionedAt.String
	}
	equipment.Icon = iconOrDefault(icon)
	equipment.GroupID = groupIDOrNone(groupID)
	if hours.Valid {
		equipment.Hours = &hours.Float64
	}
	if hoursUpdatedAt.Valid {
		equipment.HoursUpdatedAt = &hoursUpdatedAt.Time
	}
	return equipment, nil
}

func getEquipment(db interface {
	rowQuerier
	querier
}, id int) (*models.Equipment, error) {
	equipment, err := scanEquipment(db.QueryRow(equipmentSelect+` WHERE e.id = ?`, id))
	if err != nil {
		return nil, err
	}
	if equipment.Replacements, err = equipmentReplacements(db, id); err != nil {
		return nil, err
	}
	return equipment, nil
}

// iconOrDefault returns the stored icon, falling back to the default emoji when
// it is NULL or empty (e.g. rows created before the icon column existed).
func iconOrDefault(icon sql.NullString) string {
	if icon.Valid && icon.String != "" {
		return icon.String
	}
	return DefaultEquipmentIcon
}

// groupIDOrNone returns the equipment's group, or nil when it belongs to none.
func groupIDOrNone(id sql.NullInt64) *int {
	if !id.Valid {
		return nil
	}
	v := int(id.Int64)
	return &v
}

// UpdateEquipment updates editable equipment metadata. It never writes the
// hour-meter reading or its freshness: see SetEquipmentHours. spaceID is the
// equipment's space; a group of another space is refused with
// ErrGroupNotInSpace, changing nothing.
func UpdateEquipment(db *sql.DB, spaceID int64, equipment *models.Equipment) error {
	equipment.UpdatedAt = time.Now()
	if equipment.Icon == "" {
		equipment.Icon = DefaultEquipmentIcon
	}

	return InTx(db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(
			`UPDATE equipments SET name = ?, description = ?, commissioned_at = ?, decommissioned_at = ?, icon = ?, group_id = ?, tracks_hours = ?, updated_at = ?
		 WHERE id = ?`,
			equipment.Name,
			equipment.Description,
			equipment.CommissionedAt,
			equipment.DecommissionedAt,
			equipment.Icon,
			equipment.GroupID,
			equipment.TracksHours,
			equipment.UpdatedAt,
			equipment.ID,
		); err != nil {
			return err
		}
		return requireGroupInSpace(tx, spaceID, equipment.GroupID)
	})
}

// SetEquipmentHours writes the hour-meter reading and its freshness, unless
// the stored reading is higher: the meter never goes backwards, even when two
// requests race. It reports whether the reading was written. Only the
// hourmeter package calls it, since it owns the rules for changing the reading.
func SetEquipmentHours(db *sql.DB, id int, hours float64, at time.Time) (bool, error) {
	return setEquipmentHours(db, id, hours, at)
}

// SetEquipmentHoursTx is SetEquipmentHours within the caller's transaction;
// only the hourmeter package calls it too.
func SetEquipmentHoursTx(tx *sql.Tx, id int, hours float64, at time.Time) (bool, error) {
	return setEquipmentHours(tx, id, hours, at)
}

func setEquipmentHours(db execer, id int, hours float64, at time.Time) (bool, error) {
	res, err := db.Exec(
		`UPDATE equipments SET hours = ?, hours_updated_at = ?, updated_at = ?
		 WHERE id = ? AND (hours IS NULL OR hours <= ?)`,
		hours, at, at, id, hours,
	)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	return n > 0, nil
}

// CorrectEquipmentHours writes the hour-meter reading and its freshness
// whatever the stored reading, lower included. It is "Correct reading", the
// one path allowed to lower the meter; only the hourmeter package calls it.
func CorrectEquipmentHours(db *sql.DB, id int, hours float64, at time.Time) error {
	_, err := db.Exec(
		`UPDATE equipments SET hours = ?, hours_updated_at = ?, updated_at = ? WHERE id = ?`,
		hours, at, at, id,
	)
	return err
}

// RestoreEquipmentHoursTx puts back, in tx, the reading and the freshness an
// undo token held before a batch: any values, the stored ones included, at
// their exact timestamps. Nil clears. Only the hourmeter package calls it,
// through RestoreUndo: an undo is the other path that can move the meter back,
// and it restores what the batch itself left, nothing else.
func RestoreEquipmentHoursTx(tx *sql.Tx, id int, hours *float64, hoursUpdatedAt *time.Time) error {
	_, err := tx.Exec(
		`UPDATE equipments SET hours = ?, hours_updated_at = ?, updated_at = ? WHERE id = ?`,
		hours, hoursUpdatedAt, time.Now(), id,
	)
	return err
}

// ListEquipments returns the equipments of a space.
func ListEquipments(db *sql.DB, spaceID int64) ([]models.Equipment, error) {
	rows, err := db.Query(equipmentSelect+` WHERE e.space_id = ?`, spaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	equipments := make([]models.Equipment, 0)
	for rows.Next() {
		equipment, err := scanEquipment(rows)
		if err != nil {
			return nil, err
		}
		equipments = append(equipments, *equipment)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	replacements, err := spaceReplacements(db, spaceID)
	if err != nil {
		return nil, err
	}
	for i := range equipments {
		equipments[i].Replacements = replacements[equipments[i].ID]
	}
	return equipments, nil
}
