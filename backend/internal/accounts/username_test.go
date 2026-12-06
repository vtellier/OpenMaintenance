package accounts

import (
	"errors"
	"strings"
	"testing"
)

// Issue #45: 3 to 32 characters, letters a-z, digits, ".", "_" and "-",
// stored in lower case.
func TestNormalizeUsername(t *testing.T) {
	tests := []struct {
		name  string
		input string
		want  string
		err   error
	}{
		{"plain", "alice", "alice", nil},
		{"any case is accepted and lower-cased", "Alice", "alice", nil},
		{"digits and separators", "a.l_i-c3", "a.l_i-c3", nil},
		{"exactly 3 characters", "abc", "abc", nil},
		{"exactly 32 characters", strings.Repeat("a", 32), strings.Repeat("a", 32), nil},
		{"2 characters is too short", "ab", "", ErrInvalidUsername},
		{"33 characters is too long", strings.Repeat("a", 33), "", ErrInvalidUsername},
		{"empty", "", "", ErrInvalidUsername},
		{"a space", "alice smith", "", ErrInvalidUsername},
		{"surrounding spaces are not trimmed", " alice", "", ErrInvalidUsername},
		{"an accented letter", "aliçe", "", ErrInvalidUsername},
		{"an at sign", "alice@home", "", ErrInvalidUsername},
		{"a slash", "al/ice", "", ErrInvalidUsername},
		{"a newline", "alice\n", "", ErrInvalidUsername},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := NormalizeUsername(tt.input)
			if !errors.Is(err, tt.err) || got != tt.want {
				t.Errorf("NormalizeUsername(%q) = %q, %v; want %q, %v", tt.input, got, err, tt.want, tt.err)
			}
		})
	}
}
