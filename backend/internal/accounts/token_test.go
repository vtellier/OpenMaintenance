package accounts

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"testing"
)

// Issue #45: a token is 32 random bytes in base64url; only its SHA-256 hash
// is stored.
func TestNewToken(t *testing.T) {
	token, hash, err := NewToken()
	if err != nil {
		t.Fatalf("NewToken: %v", err)
	}
	raw, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil || len(raw) != 32 {
		t.Fatalf("token = %q: want 32 bytes of unpadded base64url (got %d bytes, err %v)", token, len(raw), err)
	}
	sum := sha256.Sum256(raw)
	if want := hex.EncodeToString(sum[:]); hash != want {
		t.Errorf("hash = %q, want the SHA-256 of the token's bytes, %q", hash, want)
	}
	if hash != HashToken(token) {
		t.Errorf("HashToken(token) = %q, want %q", HashToken(token), hash)
	}

	other, _, _ := NewToken()
	if other == token {
		t.Errorf("two tokens are equal: %q", token)
	}
}

func TestHashToken_UnreadableTokenHashesToNothingStored(t *testing.T) {
	if got := HashToken("not base64 !!"); got != "" {
		t.Errorf("HashToken of garbage = %q, want empty", got)
	}
}
