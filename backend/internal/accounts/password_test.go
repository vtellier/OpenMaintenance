package accounts

import (
	"errors"
	"strings"
	"testing"
)

// Issue #45: the password rules of doc/accounts.md.
func TestValidatePassword(t *testing.T) {
	tests := []struct {
		name     string
		username string
		password string
		want     error
	}{
		{"12 characters is enough", "alice", "kxqv-9fmz-72p", nil},
		{"exactly 12 characters", "alice", "kxqv9fmz72pw", nil},
		{"11 characters is too short", "alice", "kxqv9fmz72p", ErrPasswordTooShort},
		{"empty", "alice", "", ErrPasswordTooShort},
		{"no rule about digits, capitals or symbols", "alice", "onlylowercase", nil},
		{"spaces count as characters", "alice", "a b c d e f g", nil},
		{"11 characters and a space is still short", "alice", "abcde fghij", ErrPasswordTooShort},
		{"characters, not bytes: 12 accented letters", "alice", strings.Repeat("é", 12), nil},
		{"characters, not bytes: 11 accented letters", "alice", strings.Repeat("é", 11), ErrPasswordTooShort},
		{"256 characters is allowed", "alice", strings.Repeat("x", 256), nil},
		{"257 characters is too long", "alice", strings.Repeat("x", 257), ErrPasswordTooLong},
		{"the username itself", "alice-the-user", "alice-the-user", ErrPasswordIsUsername},
		{"the username, whatever the case", "alice-the-user", "Alice-The-USER", ErrPasswordIsUsername},
		{"a common password", "alice", "1q2w3e4r5t6y", ErrPasswordTooCommon},
		{"a common password, whatever the case", "alice", "1Q2W3E4R5T6Y", ErrPasswordTooCommon},
		{"a common password, spaces are not trimmed", "alice", "1q2w3e4r5t6y ", nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := ValidatePassword(tt.username, tt.password)
			if !errors.Is(got, tt.want) {
				t.Errorf("ValidatePassword(%q, %q) = %v, want %v", tt.username, tt.password, got, tt.want)
			}
		})
	}
}

// Issue #45: a refused password gets the reason of the rule it breaks.
func TestValidatePassword_ReasonsAreReadable(t *testing.T) {
	for _, err := range []error{ErrPasswordTooShort, ErrPasswordTooLong, ErrPasswordIsUsername, ErrPasswordTooCommon} {
		if err.Error() == "" {
			t.Errorf("%#v has an empty message", err)
		}
	}
	if got, want := ErrPasswordTooShort.Error(), "Use at least 12 characters."; got != want {
		t.Errorf("too short message = %q, want %q", got, want)
	}
}
