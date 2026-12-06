package accounts

import "errors"

var ErrInvalidUsername = errors.New("A username has 3 to 32 characters: letters a-z, digits, \".\", \"_\" and \"-\".")

// NormalizeUsername returns the stored form of a username: lower case.
// Signing in accepts any case, so this is also how a typed username is read.
func NormalizeUsername(username string) (string, error) {
	if len(username) < 3 || len(username) > 32 {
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
