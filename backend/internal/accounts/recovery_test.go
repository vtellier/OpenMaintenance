package accounts

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"testing"
)

// Issue #236: recovery codes replace a code from the app when the phone is
// lost — 10 codes, shown once, stored hashed (doc/accounts.md, "Recovery
// codes").

func TestNewRecoveryCode_Format(t *testing.T) {
	code, err := NewRecoveryCode()
	if err != nil {
		t.Fatalf("NewRecoveryCode: %v", err)
	}
	if len(code) != 11 || code[5] != '-' {
		t.Errorf("code = %q, want two groups of 5 with a dash", code)
	}
	for i, r := range code {
		if i == 5 {
			continue
		}
		if !strings.ContainsRune(recoveryAlphabet, r) {
			t.Errorf("code = %q: %q is not in the alphabet", code, r)
		}
	}
	// No look-alike characters in the alphabet.
	for _, r := range "ilouILU" {
		if strings.ContainsRune(recoveryAlphabet, r) {
			t.Errorf("alphabet contains %q", r)
		}
	}
	if len(recoveryAlphabet) != 32 {
		t.Errorf("alphabet has %d characters, want 32", len(recoveryAlphabet))
	}
}

func TestNewRecoveryCodes(t *testing.T) {
	codes, err := NewRecoveryCodes(10)
	if err != nil {
		t.Fatalf("NewRecoveryCodes: %v", err)
	}
	if len(codes) != 10 {
		t.Fatalf("got %d codes, want 10", len(codes))
	}
	seen := map[string]bool{}
	for _, c := range codes {
		if seen[c] {
			t.Errorf("code %q appears twice", c)
		}
		seen[c] = true
	}
}

func TestNormalizeRecoveryCode(t *testing.T) {
	tests := []struct {
		name string
		in   string
		want string
	}{
		{"as made", "k7qm2-x9cfd", "k7qm2x9cfd"},
		{"upper case", "K7QM2-X9CFD", "k7qm2x9cfd"},
		{"no dash", "k7qm2x9cfd", "k7qm2x9cfd"},
		{"spaces", "k7qm2 x9cfd", "k7qm2x9cfd"},
		{"dash and spaces", "K7QM2 - X9CFD", "k7qm2x9cfd"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := NormalizeRecoveryCode(tt.in); got != tt.want {
				t.Errorf("NormalizeRecoveryCode(%q) = %q, want %q", tt.in, got, tt.want)
			}
		})
	}
}

// TestHashRecoveryCode pins what is stored: the hash of the normalized code,
// so any way of typing a code finds it.
func TestHashRecoveryCode(t *testing.T) {
	got := HashRecoveryCode("K7QM2-X9CFD")
	sum := sha256.Sum256([]byte("k7qm2x9cfd"))
	want := hex.EncodeToString(sum[:])
	if got != want {
		t.Errorf("HashRecoveryCode = %q, want %q", got, want)
	}
	if got == "k7qm2x9cfd" {
		t.Error("the code is stored in clear")
	}
}
