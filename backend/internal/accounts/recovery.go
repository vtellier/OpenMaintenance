package accounts

import (
	"crypto/rand"
	"fmt"
)

// Recovery codes (doc/accounts.md, "Recovery codes"): ten one-time codes,
// each 10 characters in two groups of 5 (`k7qm2-x9cfd`), from the 32
// lower-case letters and digits that cannot be mistaken for one another —
// 50 random bits a code. Typed in any case, with or without the dash or
// spaces; stored only as a SHA-256 hash.

// recoveryAlphabet is 0-9 and a-z without i, l, o and u.
const recoveryAlphabet = "0123456789abcdefghjkmnpqrstvwxyz"

const recoveryCodeChars = 10

// NewRecoveryCode returns one recovery code, k7qm2-x9cfd.
func NewRecoveryCode() (string, error) {
	// A byte picks a character: 32 divides 256, so a random byte makes a
	// fair choice with no bias.
	raw := make([]byte, recoveryCodeChars)
	if _, err := rand.Read(raw); err != nil {
		return "", fmt.Errorf("new recovery code: %w", err)
	}
	code := make([]byte, 0, recoveryCodeChars+1)
	for i, b := range raw {
		if i == recoveryCodeChars/2 {
			code = append(code, '-')
		}
		code = append(code, recoveryAlphabet[b%uint8(len(recoveryAlphabet))])
	}
	return string(code), nil
}

// NewRecoveryCodes returns n fresh recovery codes, the set handed to the
// person once.
func NewRecoveryCodes(n int) ([]string, error) {
	codes := make([]string, 0, n)
	for i := 0; i < n; i++ {
		code, err := NewRecoveryCode()
		if err != nil {
			return nil, err
		}
		codes = append(codes, code)
	}
	return codes, nil
}

// NormalizeRecoveryCode is a recovery code as the person typed it, ready to
// compare: lower case, without the dash and spaces.
func NormalizeRecoveryCode(code string) string {
	out := make([]byte, 0, len(code))
	for _, r := range code {
		switch r {
		case '-', ' ':
			continue
		case 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
			'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z':
			r += 'a' - 'A'
		}
		out = append(out, byte(r))
	}
	return string(out)
}

// HashRecoveryCode returns what is stored: the hash of the normalized code.
func HashRecoveryCode(code string) string {
	return hashBytes([]byte(NormalizeRecoveryCode(code)))
}
