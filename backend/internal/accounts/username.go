package accounts

import (
	"fmt"

	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

const (
	minUsernameLength = 3
	maxUsernameLength = 32
)

var ErrInvalidUsername = apierror.New(generated.ErrorCodeUsernameInvalid,
	fmt.Sprintf("A username has %d to %d characters: letters a-z, digits, \".\", \"_\" and \"-\".", minUsernameLength, maxUsernameLength),
	apierror.Params{"min": minUsernameLength, "max": maxUsernameLength})

// NormalizeUsername returns the stored form of a username: lower case.
// Signing in accepts any case, so this is also how a typed username is read.
func NormalizeUsername(username string) (string, error) {
	if len(username) < minUsernameLength || len(username) > maxUsernameLength {
		return "", ErrInvalidUsername
	}
	out := make([]byte, len(username))
	for i := 0; i < len(username); i++ {
		c := username[i]
		switch {
		case c >= 'A' && c <= 'Z':
			c += 'a' - 'A'
		case c >= 'a' && c <= 'z', c >= '0' && c <= '9', c == '.', c == '_', c == '-':
		default:
			return "", ErrInvalidUsername
		}
		out[i] = c
	}
	return string(out), nil
}
