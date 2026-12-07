package accounts

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
)

const tokenBytes = 32

// NewToken returns a random token (32 bytes, base64url) and the hash that is
// stored in its place.
func NewToken() (token, hash string, err error) {
	raw := make([]byte, tokenBytes)
	if _, err := rand.Read(raw); err != nil {
		return "", "", fmt.Errorf("new token: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(raw), hashBytes(raw), nil
}

// HashToken returns the stored hash of a token a client sent, or "" when it
// is not a token at all (which no stored hash equals).
func HashToken(token string) string {
	raw, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil || len(raw) != tokenBytes {
		return ""
	}
	return hashBytes(raw)
}

func hashBytes(raw []byte) string {
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}
