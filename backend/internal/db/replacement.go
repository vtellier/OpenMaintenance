package db

import (
	"database/sql"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

// querier is satisfied by both *sql.DB and *sql.Tx.
type querier interface {
	Query(query string, args ...any) (*sql.Rows, error)
}

// loadReplacements returns the hour-meter replacements matching where, by
// equipment, each equipment's by date.
func loadReplacements(db querier, where string, args ...any) (map[int]models.Replacements, error) {
	rows, err := db.Query(`SELECT id, equipment_id, date, hours_at, meter_start FROM interventions
		WHERE meter_start IS NOT NULL AND hours_at IS NOT NULL AND `+where+` ORDER BY date, id`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	byEquipment := map[int]models.Replacements{}
	for rows.Next() {
		var r models.Replacement
		var equipmentID int
		if err := rows.Scan(&r.InterventionID, &equipmentID, &r.Date, &r.HoursAt, &r.MeterStart); err != nil {
			return nil, err
		}
		byEquipment[equipmentID] = append(byEquipment[equipmentID], r)
	}
	return byEquipment, rows.Err()
}

func equipmentReplacements(db querier, equipmentID int) (models.Replacements, error) {
	byEquipment, err := loadReplacements(db, "equipment_id = ?", equipmentID)
	return byEquipment[equipmentID], err
}

func spaceReplacements(db querier, spaceID int64) (map[int]models.Replacements, error) {
	return loadReplacements(db, "equipment_id IN (SELECT id FROM equipments WHERE space_id = ?)", spaceID)
}

// fillTotals sets the computed total hours of each intervention from its
// equipment's replacements.
func fillTotals(interventions []models.Intervention, byEquipment map[int]models.Replacements) {
	for i := range interventions {
		inv := &interventions[i]
		var replacements models.Replacements
		if inv.EquipmentID != nil {
			replacements = byEquipment[*inv.EquipmentID]
		}
		inv.HoursTotal = replacements.TotalAt(*inv)
	}
}

// ListInterventionsByEquipmentTx returns every intervention of an equipment,
// within the caller's transaction.
func ListInterventionsByEquipmentTx(tx *sql.Tx, equipmentID int) ([]models.Intervention, error) {
	return queryInterventions(tx, "equipment_id = ?", equipmentID)
}
