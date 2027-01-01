// Package accounts holds the rules about accounts that do not need a
// database: the username, the password and how a password is stored.
// See doc/accounts.md.
package accounts

import (
	_ "embed"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

const (
	MinPasswordLength = 12
	MaxPasswordLength = 256
)

// Each error is the reason shown to the person whose password was refused.
var (
	ErrPasswordTooShort = apierror.New(generated.ErrorCodePasswordTooShort,
		fmt.Sprintf("Use at least %d characters.", MinPasswordLength), apierror.Params{"min": MinPasswordLength})
	ErrPasswordTooLong = apierror.New(generated.ErrorCodePasswordTooLong,
		fmt.Sprintf("Use at most %d characters.", MaxPasswordLength), apierror.Params{"max": MaxPasswordLength})
	ErrPasswordIsUsername = apierror.New(generated.ErrorCodePasswordIsUsername, "The password must not be the username.", nil)
	ErrPasswordTooCommon  = apierror.New(generated.ErrorCodePasswordTooCommon, "This password is too common. Choose another one.", nil)
)

// commonPasswords: the passwords of 12 characters or more among the first
// 100,000 of SecLists' Pwdb_top-1000000.txt (MIT licence), lower-cased, one
// per line.
//
//go:embed commonpasswords.txt
var commonPasswordsFile string

var commonPasswords = func() map[string]struct{} {
	set := make(map[string]struct{})
	for _, line := range strings.Split(commonPasswordsFile, "\n") {
		if line != "" {
			set[line] = struct{}{}
		}
	}
	return set
}()

// ValidatePassword checks a password about to be chosen for the account of
// the given username. Nothing is trimmed: spaces count and are kept as typed.
func ValidatePassword(username, password string) error {
	switch n := utf8.RuneCountInString(password); {
	case n < MinPasswordLength:
		return ErrPasswordTooShort
	case n > MaxPasswordLength:
		return ErrPasswordTooLong
	}
	if strings.EqualFold(password, username) {
		return ErrPasswordIsUsername
	}
	if _, common := commonPasswords[strings.ToLower(password)]; common {
		return ErrPasswordTooCommon
	}
	return nil
}
