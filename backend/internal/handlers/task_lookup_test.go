package handlers

import (
	"errors"
	"path/filepath"
	"testing"

	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #233: a database failure while the task of an intervention is looked
// up is a server error, not a refusal ("Task not found" is a 400).
func TestValidateForTask_DatabaseFailureIsNotARefusal(t *testing.T) {
	database, err := db.InitDB(filepath.Join(t.TempDir(), "t.db"), "test", db.BackupConfig{Enabled: false})
	if err != nil {
		t.Fatal(err)
	}
	database.Close() // every query now fails

	taskID := 1
	err = validateForTask(database, 1, &models.Intervention{TaskID: &taskID})
	if err == nil {
		t.Fatal("expected an error")
	}
	var r refusal
	if err.Error() == errTaskNotFound || errors.As(err, &r) {
		t.Fatalf("a database failure answered as a refusal: %v", err)
	}
}
