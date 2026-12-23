package db

import (
	"database/sql"
	"errors"
	"testing"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/accounts"
)

// Issue #236: the second factor's storage (doc/accounts.md, "Second factor"):
// one row per account — a setup until its first code is confirmed — ten
// recovery-code hashes, and the account's other sessions ended when the
// factor turns on.

// TestSecondFactor_SetupLifecycle: a setup waits unconfirmed, a restart of it
// replaces it, and confirming marks it on with the accepted step recorded.
func TestSecondFactor_SetupLifecycle(t *testing.T) {
	database := openTestDB(t)
	acc, _, err := AddAccount(database, "Alice", false, time.Now())
	if err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	now := time.Now()

	secret, err := accounts.NewTOTPSecret()
	if err != nil {
		t.Fatalf("NewTOTPSecret: %v", err)
	}
	if err := StartSecondFactorSetup(database, acc.ID, secret, now); err != nil {
		t.Fatalf("StartSecondFactorSetup: %v", err)
	}
	sf, ok, err := GetSecondFactor(database, acc.ID)
	if err != nil {
		t.Fatalf("GetSecondFactor: %v", err)
	}
	if !ok {
		t.Fatal("the setup is not stored")
	}
	if sf.ConfirmedAt != nil {
		t.Error("a fresh setup is confirmed")
	}
	if sf.LastStep != -1 {
		t.Errorf("LastStep of a fresh setup = %d, want -1", sf.LastStep)
	}
	if string(sf.Secret) != string(secret) {
		t.Error("the stored secret is not the one given")
	}

	// Starting again replaces the secret and the clock.
	later := now.Add(time.Minute)
	second, err := accounts.NewTOTPSecret()
	if err != nil {
		t.Fatalf("NewTOTPSecret: %v", err)
	}
	if err := StartSecondFactorSetup(database, acc.ID, second, later); err != nil {
		t.Fatalf("StartSecondFactorSetup again: %v", err)
	}
	sf, ok, err = GetSecondFactor(database, acc.ID)
	if err != nil || !ok {
		t.Fatalf("GetSecondFactor: ok=%v err=%v", ok, err)
	}
	if string(sf.Secret) != string(second) {
		t.Error("a restart of the setup kept the old secret")
	}
	if !sf.CreatedAt.Equal(later.Truncate(time.Second)) {
		t.Errorf("CreatedAt = %v, want %v", sf.CreatedAt, later)
	}

	// Confirming marks it on, records the step of the first code and stores
	// the first recovery codes, together.
	confirmedAt := now.Add(2 * time.Minute)
	if err := ConfirmSecondFactor(database, acc.ID, 0, 1234, confirmedAt, nil); err != nil {
		t.Fatalf("ConfirmSecondFactor: %v", err)
	}
	sf, ok, err = GetSecondFactor(database, acc.ID)
	if err != nil || !ok {
		t.Fatalf("GetSecondFactor: ok=%v err=%v", ok, err)
	}
	if sf.ConfirmedAt == nil {
		t.Fatal("the second factor is not confirmed")
	}
	if sf.LastStep != 1234 {
		t.Errorf("LastStep = %d, want 1234", sf.LastStep)
	}
	if !sf.ConfirmedAt.Equal(confirmedAt.Truncate(time.Second)) {
		t.Errorf("ConfirmedAt = %v, want %v", sf.ConfirmedAt, confirmedAt)
	}
}

// TestConfirmSecondFactor_EndsOtherSessions: the sessions opened without a
// code end when the second factor turns on; the one in use stays
// (doc/accounts.md, "Turning it on").
func TestConfirmSecondFactor_EndsOtherSessions(t *testing.T) {
	database := openTestDB(t)
	acc, _, err := AddAccount(database, "Alice", false, time.Now())
	if err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	now := time.Now()
	secret, err := accounts.NewTOTPSecret()
	if err != nil {
		t.Fatalf("NewTOTPSecret: %v", err)
	}
	if err := StartSecondFactorSetup(database, acc.ID, secret, now); err != nil {
		t.Fatalf("StartSecondFactorSetup: %v", err)
	}
	keep, _, err := CreateSession(database, acc.ID, now)
	if err != nil {
		t.Fatalf("CreateSession keep: %v", err)
	}
	other, _, err := CreateSession(database, acc.ID, now)
	if err != nil {
		t.Fatalf("CreateSession other: %v", err)
	}
	var keepID, otherID int64
	if err := database.QueryRow(`SELECT id FROM sessions WHERE token_hash = ?`, accounts.HashToken(keep)).Scan(&keepID); err != nil {
		t.Fatalf("keep session id: %v", err)
	}
	if err := database.QueryRow(`SELECT id FROM sessions WHERE token_hash = ?`, accounts.HashToken(other)).Scan(&otherID); err != nil {
		t.Fatalf("other session id: %v", err)
	}

	if err := ConfirmSecondFactor(database, acc.ID, keepID, 99, now, nil); err != nil {
		t.Fatalf("ConfirmSecondFactor: %v", err)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM sessions WHERE id = ?`, otherID); n != 0 {
		t.Error("the other session survived the confirmation")
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM sessions WHERE id = ?`, keepID); n != 1 {
		t.Error("the session in use did not survive the confirmation")
	}
}

// TestRemoveSecondFactor: removing it deletes the secret, the setup and the
// recovery codes, and nothing else.
func TestRemoveSecondFactor(t *testing.T) {
	database := openTestDB(t)
	acc, _, err := AddAccount(database, "Alice", false, time.Now())
	if err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	now := time.Now()
	secret, err := accounts.NewTOTPSecret()
	if err != nil {
		t.Fatalf("NewTOTPSecret: %v", err)
	}
	if err := StartSecondFactorSetup(database, acc.ID, secret, now); err != nil {
		t.Fatalf("StartSecondFactorSetup: %v", err)
	}
	if err := ConfirmSecondFactor(database, acc.ID, 0, 7, now, nil); err != nil {
		t.Fatalf("ConfirmSecondFactor: %v", err)
	}
	hashes := []string{accounts.HashRecoveryCode("k7qm2-x9cfd"), accounts.HashRecoveryCode("e4f6a-9hjkl")}
	if err := StoreRecoveryCodes(database, acc.ID, hashes); err != nil {
		t.Fatalf("StoreRecoveryCodes: %v", err)
	}

	if err := RemoveSecondFactor(database, acc.ID); err != nil {
		t.Fatalf("RemoveSecondFactor: %v", err)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM second_factors WHERE account_id = ?`, acc.ID); n != 0 {
		t.Error("the second factor survived the removal")
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM recovery_codes WHERE account_id = ?`, acc.ID); n != 0 {
		t.Error("the recovery codes survived the removal")
	}
}

// TestRecoveryCodes: storing a set replaces the previous one, a used code is
// deleted, and the count follows.
func TestRecoveryCodes(t *testing.T) {
	database := openTestDB(t)
	acc, _, err := AddAccount(database, "Alice", false, time.Now())
	if err != nil {
		t.Fatalf("AddAccount: %v", err)
	}

	first := []string{
		accounts.HashRecoveryCode("k7qm2-x9cfd"),
		accounts.HashRecoveryCode("e4f6a-9hjkl"),
		accounts.HashRecoveryCode("m3n5p-7q9rs"),
	}
	if err := StoreRecoveryCodes(database, acc.ID, first); err != nil {
		t.Fatalf("StoreRecoveryCodes: %v", err)
	}
	if n, err := CountRecoveryCodes(database, acc.ID); err != nil || n != 3 {
		t.Fatalf("CountRecoveryCodes = %d, err=%v, want 3", n, err)
	}

	// Any way of typing a code finds its hash (doc/accounts.md, "Typed in
	// any case").
	used, err := ConsumeRecoveryCode(database, acc.ID, accounts.HashRecoveryCode("K7QM2 X9CFD"))
	if err != nil || !used {
		t.Fatalf("ConsumeRecoveryCode = %v, err=%v, want true", used, err)
	}
	if n, err := CountRecoveryCodes(database, acc.ID); err != nil || n != 2 {
		t.Errorf("count after one use = %d, err=%v, want 2", n, err)
	}
	if used, err := ConsumeRecoveryCode(database, acc.ID, accounts.HashRecoveryCode("k7qm2-x9cfd")); err != nil || used {
		t.Error("a used recovery code was accepted again")
	}
	if used, err := ConsumeRecoveryCode(database, acc.ID, accounts.HashRecoveryCode("no-such-code")); err != nil || used {
		t.Error("an unknown recovery code was accepted")
	}

	// A new set replaces every old code.
	second := []string{accounts.HashRecoveryCode("zzzzz-zzzzz")}
	if err := StoreRecoveryCodes(database, acc.ID, second); err != nil {
		t.Fatalf("StoreRecoveryCodes again: %v", err)
	}
	if n, err := CountRecoveryCodes(database, acc.ID); err != nil || n != 1 {
		t.Errorf("count after a replacement = %d, err=%v, want 1", n, err)
	}
	if used, err := ConsumeRecoveryCode(database, acc.ID, first[1]); err != nil || used {
		t.Error("an old recovery code still worked after the replacement")
	}
}

// TestDeleteUnconfirmedSetups: a setup older than 15 minutes is removed at
// startup; a confirmed second factor and a fresh setup stay.
func TestDeleteUnconfirmedSetups(t *testing.T) {
	database := openTestDB(t)
	now := time.Now()
	oldAcc, _, err := AddAccount(database, "Alice", false, now)
	if err != nil {
		t.Fatalf("AddAccount alice: %v", err)
	}
	keptAcc, _, err := AddAccount(database, "Bob", false, now)
	if err != nil {
		t.Fatalf("AddAccount bob: %v", err)
	}
	freshAcc, _, err := AddAccount(database, "Carol", false, now)
	if err != nil {
		t.Fatalf("AddAccount carol: %v", err)
	}
	secret, err := accounts.NewTOTPSecret()
	if err != nil {
		t.Fatalf("NewTOTPSecret: %v", err)
	}

	// A stale setup: started before the 15-minute window.
	if err := StartSecondFactorSetup(database, oldAcc.ID, secret, now.Add(-SecondFactorSetupValidity-time.Minute)); err != nil {
		t.Fatalf("StartSecondFactorSetup: %v", err)
	}
	// A fresh setup: started now.
	if err := StartSecondFactorSetup(database, freshAcc.ID, secret, now.Add(-2*time.Minute)); err != nil {
		t.Fatalf("StartSecondFactorSetup: %v", err)
	}
	// A confirmed second factor, started even earlier.
	if err := StartSecondFactorSetup(database, keptAcc.ID, secret, now.Add(-time.Hour)); err != nil {
		t.Fatalf("StartSecondFactorSetup: %v", err)
	}
	if err := ConfirmSecondFactor(database, keptAcc.ID, 0, 1, now.Add(-time.Hour).Add(time.Minute), nil); err != nil {
		t.Fatalf("ConfirmSecondFactor: %v", err)
	}

	if err := DeleteUnconfirmedSetups(database, now); err != nil {
		t.Fatalf("DeleteUnconfirmedSetups: %v", err)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM second_factors WHERE account_id = ?`, oldAcc.ID); n != 0 {
		t.Error("the stale setup survived")
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM second_factors WHERE account_id = ?`, freshAcc.ID); n != 1 {
		t.Error("the fresh setup was removed")
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM second_factors WHERE account_id = ?`, keptAcc.ID); n != 1 {
		t.Error("the confirmed second factor was removed")
	}
}

// TestDeleteAccount_RemovesSecondFactor: an account's second factor and
// recovery codes go with the account (foreign keys are not enforced).
func TestDeleteAccount_RemovesSecondFactor(t *testing.T) {
	database := openTestDB(t)
	// An admin that keeps the instance and its space alive.
	if _, _, err := AddAccount(database, "Root", true, time.Now()); err != nil {
		t.Fatalf("AddAccount root: %v", err)
	}
	acc, _, err := AddAccount(database, "Alice", false, time.Now())
	if err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	now := time.Now()
	secret, err := accounts.NewTOTPSecret()
	if err != nil {
		t.Fatalf("NewTOTPSecret: %v", err)
	}
	if err := StartSecondFactorSetup(database, acc.ID, secret, now); err != nil {
		t.Fatalf("StartSecondFactorSetup: %v", err)
	}
	if err := ConfirmSecondFactor(database, acc.ID, 0, 5, now, nil); err != nil {
		t.Fatalf("ConfirmSecondFactor: %v", err)
	}
	if err := StoreRecoveryCodes(database, acc.ID, []string{accounts.HashRecoveryCode("k7qm2-x9cfd")}); err != nil {
		t.Fatalf("StoreRecoveryCodes: %v", err)
	}

	if err := DeleteAccount(database, acc.Username); err != nil {
		t.Fatalf("DeleteAccount: %v", err)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM second_factors`); n != 0 {
		t.Error("the second factor survived the account")
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM recovery_codes`); n != 0 {
		t.Error("the recovery codes survived the account")
	}
}

// TestPendingSession (doc/accounts.md, "Signing in with a second factor"):
// a pending session waits for a code — it is marked pending, writes no
// "last seen", and ends when the code is right, replaced by an ordinary
// session.
func TestPendingSession(t *testing.T) {
	database := openTestDB(t)
	acc, _, err := AddAccount(database, "Alice", false, time.Now())
	if err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	now := time.Now().UTC()

	token, expiresAt, err := CreatePendingSession(database, acc.ID, now)
	if err != nil {
		t.Fatalf("CreatePendingSession: %v", err)
	}
	if d := expiresAt.Sub(now); d < PendingSessionLifetime-time.Second || d > PendingSessionLifetime {
		t.Errorf("the pending session ends at %v, want %v from now", expiresAt, PendingSessionLifetime)
	}
	use, ok, err := UseSession(database, token, now)
	if err != nil || !ok {
		t.Fatalf("UseSession: ok=%v err=%v", ok, err)
	}
	if !use.Pending {
		t.Error("a pending session does not say it is pending")
	}
	if use.Account.ID != acc.ID {
		t.Errorf("the pending session belongs to account %d, want %d", use.Account.ID, acc.ID)
	}
	// The password step is not a use: no "last seen" until the code is right.
	var lastSeen sql.NullTime
	if err := database.QueryRow(`SELECT last_seen_at FROM accounts WHERE id = ?`, acc.ID).Scan(&lastSeen); err != nil {
		t.Fatalf("read last_seen_at: %v", err)
	}
	if lastSeen.Valid {
		t.Error("the password step wrote a last seen")
	}

	newToken, newExpiry, err := FinishPendingSession(database, use.ID, acc.ID, now)
	if err != nil {
		t.Fatalf("FinishPendingSession: %v", err)
	}
	if newToken == "" || newToken == token {
		t.Error("the ordinary session reuses the pending token")
	}
	if d := newExpiry.Sub(now); d < SessionLifetime-time.Second {
		t.Errorf("the ordinary session ends at %v, want %v from now", newExpiry, SessionLifetime)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM sessions WHERE id = ?`, use.ID); n != 0 {
		t.Error("the pending session survived its code")
	}
	ordinary, ok, err := UseSession(database, newToken, now)
	if err != nil || !ok {
		t.Fatalf("UseSession of the ordinary session: ok=%v err=%v", ok, err)
	}
	if ordinary.Pending {
		t.Error("the ordinary session says it is pending")
	}
	// The code step writes the account's last seen.
	if err := database.QueryRow(`SELECT last_seen_at FROM accounts WHERE id = ?`, acc.ID).Scan(&lastSeen); err != nil {
		t.Fatalf("read last_seen_at: %v", err)
	}
	if !lastSeen.Valid {
		t.Error("the right code wrote no last seen")
	}
}

// TestRemoveSecondFactorForAccount: `account remove-second-factor` deletes
// the account's second factor, its setup if any and its recovery codes, and
// ends every session, a pending one included; an account without one keeps
// everything and says so (doc/accounts.md, "Server commands").
func TestRemoveSecondFactorForAccount(t *testing.T) {
	database := openTestDB(t)
	if _, _, err := AddAccount(database, "Root", true, time.Now()); err != nil {
		t.Fatalf("AddAccount root: %v", err)
	}
	acc, _, err := AddAccount(database, "Alice", false, time.Now())
	if err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	now := time.Now()
	secret, err := accounts.NewTOTPSecret()
	if err != nil {
		t.Fatalf("NewTOTPSecret: %v", err)
	}
	if err := StartSecondFactorSetup(database, acc.ID, secret, now); err != nil {
		t.Fatalf("StartSecondFactorSetup: %v", err)
	}
	if err := ConfirmSecondFactor(database, acc.ID, 0, 3, now, []string{accounts.HashRecoveryCode("k7qm2-x9cfd")}); err != nil {
		t.Fatalf("ConfirmSecondFactor: %v", err)
	}
	keep, _, err := CreateSession(database, acc.ID, now)
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	pending, _, err := CreatePendingSession(database, acc.ID, now)
	if err != nil {
		t.Fatalf("CreatePendingSession: %v", err)
	}

	removed, had, err := RemoveSecondFactorForAccount(database, "Alice")
	if err != nil {
		t.Fatalf("RemoveSecondFactorForAccount: %v", err)
	}
	if !had {
		t.Error("says the account had no second factor")
	}
	if removed.Username != acc.Username {
		t.Errorf("removed account = %q, want %q", removed.Username, acc.Username)
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM second_factors`); n != 0 {
		t.Error("the second factor survived the removal")
	}
	if n := countRows(t, database, `SELECT COUNT(*) FROM recovery_codes`); n != 0 {
		t.Error("the recovery codes survived the removal")
	}
	if _, ok, _ := UseSession(database, keep, now); ok {
		t.Error("an ordinary session survived the removal")
	}
	if _, ok, _ := UseSession(database, pending, now); ok {
		t.Error("a pending session survived the removal")
	}

	// An account without one: nothing changes, and the command says so.
	bob, _, err := AddAccount(database, "Bob", false, time.Now())
	if err != nil {
		t.Fatalf("AddAccount bob: %v", err)
	}
	session, _, err := CreateSession(database, bob.ID, now)
	if err != nil {
		t.Fatalf("CreateSession bob: %v", err)
	}
	if _, had, err = RemoveSecondFactorForAccount(database, "Bob"); err != nil || had {
		t.Fatalf("RemoveSecondFactorForAccount bob: had=%v err=%v, want false", had, err)
	}
	if _, ok, _ := UseSession(database, session, now); !ok {
		t.Error("a session ended for an account with no second factor")
	}

	if _, _, err := RemoveSecondFactorForAccount(database, "nobody"); !errors.Is(err, ErrAccountNotFound) {
		t.Errorf("an unknown account: err = %v, want ErrAccountNotFound", err)
	}
}

// TestPendingSession_ExpiryAndWrongCodes: a pending session ends when it is
// past its 5 minutes, and after 5 wrong codes; the cookie then opens nothing.
func TestPendingSession_ExpiryAndWrongCodes(t *testing.T) {
	database := openTestDB(t)
	acc, _, err := AddAccount(database, "Alice", false, time.Now())
	if err != nil {
		t.Fatalf("AddAccount: %v", err)
	}
	now := time.Now().UTC()

	token, _, err := CreatePendingSession(database, acc.ID, now)
	if err != nil {
		t.Fatalf("CreatePendingSession: %v", err)
	}
	if _, ok, err := UseSession(database, token, now.Add(PendingSessionLifetime+time.Second)); err != nil || ok {
		t.Errorf("an expired pending session: ok=%v err=%v, want ok=false", ok, err)
	}

	token, _, err = CreatePendingSession(database, acc.ID, now)
	if err != nil {
		t.Fatalf("CreatePendingSession: %v", err)
	}
	use, ok, err := UseSession(database, token, now)
	if err != nil || !ok {
		t.Fatalf("UseSession: ok=%v err=%v", ok, err)
	}
	for i := 0; i < 4; i++ {
		ended, err := FailPendingCode(database, use.ID)
		if err != nil {
			t.Fatalf("FailPendingCode %d: %v", i+1, err)
		}
		if ended {
			t.Fatalf("FailPendingCode %d ended the session early", i+1)
		}
		if _, ok, _ := UseSession(database, token, now); !ok {
			t.Fatal("the pending session ended before 5 wrong codes")
		}
	}
	ended, err := FailPendingCode(database, use.ID)
	if err != nil {
		t.Fatalf("the fifth FailPendingCode: %v", err)
	}
	if !ended {
		t.Error("the fifth wrong code did not end the pending session")
	}
	if _, ok, _ := UseSession(database, token, now); ok {
		t.Error("the pending session still opens after its 5 wrong codes")
	}
}
