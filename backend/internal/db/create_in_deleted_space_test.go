package db

import (
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #233: a create checks, in its own write transaction, that the space
// still exists, so a create racing DeleteSpace leaves no orphan row.
func TestCreatesInADeletedSpace_RefusedWithNoRow(t *testing.T) {
	database, err := InitDB(filepath.Join(t.TempDir(), "t.db"), "test", BackupConfig{})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { database.Close() })

	now := time.Now()
	owner, _, err := AddAccount(database, "owner", false, now)
	if err != nil {
		t.Fatal(err)
	}
	space, err := CreateSpace(database, owner.ID, "Gone", "none", now)
	if err != nil {
		t.Fatal(err)
	}
	if err := DeleteSpace(database, nil, space.ID); err != nil {
		t.Fatal(err)
	}

	tests := []struct {
		name   string
		create func() error
		table  string
	}{
		{"equipment", func() error {
			return CreateEquipment(database, space.Space, &models.Equipment{Name: "Boat"})
		}, "equipments"},
		{"group", func() error {
			return CreateGroup(database, space.Space, &models.Group{Name: "Garage"})
		}, "groups"},
		{"invite", func() error {
			_, _, _, err := CreateSpaceInvite(database, owner.ID, space.ID, now)
			return err
		}, "invites"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if err := tt.create(); !errors.Is(err, ErrSpaceNotFound) {
				t.Errorf("err = %v, want ErrSpaceNotFound", err)
			}
			if n := countRows(t, database, `SELECT COUNT(*) FROM `+tt.table+` WHERE space_id = ?`, space.ID); n != 0 {
				t.Errorf("%d orphan rows in %s", n, tt.table)
			}
		})
	}
}
