package db

import (
	"database/sql"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/accounts"
)

// Issue #293: the second factor's writes hold on their own, whatever the
// caller read before them. Two requests at the same time read the same row, so
// the write itself must refuse the second one.

// setupFor stores a fresh setup for a new account.
func setupFor(t *testing.T, database *sql.DB, now time.Time) (accountID int64, secret []byte) {
	t.Helper()
	acc, _, err := AddAccount(database, "Alice", false, now)
	if err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	secret, err = accounts.NewTOTPSecret()
	if err != nil {
		t.Fatalf("NewTOTPSecret: %v", err)
	}
	if err := StartSecondFactorSetup(database, acc.ID, secret, now); err != nil {
		t.Fatalf("StartSecondFactorSetup: %v", err)
	}
	return acc.ID, secret
}

func lastStep(t *testing.T, database *sql.DB, accountID int64) int64 {
	t.Helper()
	sf, ok, err := GetSecondFactor(database, accountID)
	if err != nil || !ok {
		t.Fatalf("GetSecondFactor: ok=%v err=%v", ok, err)
	}
	return sf.LastStep
}

// Issue #293: a step is recorded once, and never moves backwards.
func TestRecordAcceptedStep_OnlyALaterStep(t *testing.T) {
	tests := []struct {
		name     string
		step     int64
		wantErr  bool
		wantLast int64
	}{
		{"the same step is refused", 100, true, 100},
		{"an earlier step is refused", 99, true, 100},
		{"the next step is recorded", 101, false, 101},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			database := openTestDB(t)
			now := time.Now()
			id, _ := setupFor(t, database, now)
			if err := ConfirmSecondFactor(database, id, 0, 100, now, nil); err != nil {
				t.Fatalf("ConfirmSecondFactor: %v", err)
			}
			err := RecordAcceptedStep(database, id, tt.step)
			if (err != nil) != tt.wantErr {
				t.Errorf("RecordAcceptedStep(%d) error = %v, want an error: %v", tt.step, err, tt.wantErr)
			}
			if got := lastStep(t, database, id); got != tt.wantLast {
				t.Errorf("last step = %d, want %d", got, tt.wantLast)
			}
		})
	}
}

// Issue #293: the second of two confirmations is refused, and the recovery
// codes of the first, already shown, stay the valid ones.
func TestConfirmSecondFactor_OnlyOnce(t *testing.T) {
	database := openTestDB(t)
	now := time.Now()
	id, _ := setupFor(t, database, now)
	if err := ConfirmSecondFactor(database, id, 0, 100, now, []string{"first"}); err != nil {
		t.Fatalf("ConfirmSecondFactor: %v", err)
	}
	if err := ConfirmSecondFactor(database, id, 0, 101, now, []string{"second"}); err == nil {
		t.Error("the second confirmation was accepted")
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM recovery_codes WHERE code_hash = 'first'`); n != 1 {
		t.Error("the first confirmation's recovery code no longer works")
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM recovery_codes`); n != 1 {
		t.Errorf("%d recovery codes, want 1", n)
	}
}

// Issue #293: a setup never replaces a second factor that is on.
func TestStartSecondFactorSetup_KeepsAConfirmedOne(t *testing.T) {
	database := openTestDB(t)
	now := time.Now()
	id, secret := setupFor(t, database, now)
	if err := ConfirmSecondFactor(database, id, 0, 100, now, nil); err != nil {
		t.Fatalf("ConfirmSecondFactor: %v", err)
	}
	if err := StartSecondFactorSetup(database, id, []byte("another secret 12345"), now); err == nil {
		t.Error("a setup over a second factor that is on was accepted")
	}
	sf, ok, err := GetSecondFactor(database, id)
	if err != nil || !ok {
		t.Fatalf("GetSecondFactor: ok=%v err=%v", ok, err)
	}
	if sf.ConfirmedAt == nil || string(sf.Secret) != string(secret) || sf.LastStep != 100 {
		t.Errorf("the second factor changed: confirmed=%v last step=%d", sf.ConfirmedAt, sf.LastStep)
	}
}
