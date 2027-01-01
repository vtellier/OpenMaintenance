// Package spaces holds the rules of a space's name, slug and drawing
// (doc/spaces.md, "Name and slug", "Drawing").
package spaces

import (
	"fmt"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"golang.org/x/text/unicode/norm"
)

const (
	MinSlugLength = 2
	MaxSlugLength = 40
	MaxNameLength = 100

	// fallbackSlug is the slug of a name with nothing left to make one from,
	// as a name of emoji only.
	fallbackSlug = "space"
)

// letters that do not decompose into a base letter and an accent.
var plainLetters = strings.NewReplacer("ß", "ss", "æ", "ae", "œ", "oe", "ø", "o", "ł", "l", "đ", "d", "ð", "d", "þ", "th")

// SlugFromName makes a slug from a name: lower case, accents dropped, every
// run of other characters turned into one "-", cut to 40 characters. It is
// "space" when nothing, or a single character, is left: a slug has 2 to 40.
func SlugFromName(name string) string {
	var b strings.Builder
	dash := false
	for _, r := range plainLetters.Replace(strings.ToLower(norm.NFD.String(name))) {
		switch {
		case unicode.Is(unicode.Mn, r): // an accent, split off by NFD
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			if dash && b.Len() > 0 {
				b.WriteByte('-')
			}
			dash = false
			b.WriteRune(r)
		default:
			dash = true
		}
	}
	slug := trimDash(cut(b.String(), MaxSlugLength))
	if len(slug) < MinSlugLength {
		return fallbackSlug
	}
	return slug
}

// WithSuffix is the slug base followed by "-n", cut so the whole stays within
// 40 characters: "our-boat-2".
func WithSuffix(base string, n int) string {
	suffix := "-" + strconv.Itoa(n)
	return trimDash(cut(base, MaxSlugLength-len(suffix))) + suffix
}

func cut(s string, n int) string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

func trimDash(s string) string { return strings.Trim(s, "-") }

// ValidateSlug returns the reason a slug someone typed breaks the rules, or
// nil: 2 to 40 characters, a-z, 0-9 and "-", not at the start or the end.
func ValidateSlug(slug string) error {
	if len(slug) < MinSlugLength || len(slug) > MaxSlugLength {
		return apierror.New(generated.ErrorCodeSpaceAddressLength, fmt.Sprintf("The address needs %d to %d characters.", MinSlugLength, MaxSlugLength),
			apierror.Params{"min": MinSlugLength, "max": MaxSlugLength})
	}
	for _, r := range slug {
		if !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-') {
			return apierror.New(generated.ErrorCodeSpaceAddressCharacters, "The address can only have the letters a to z in lower case, digits and -.", nil)
		}
	}
	if slug[0] == '-' || slug[len(slug)-1] == '-' {
		return apierror.New(generated.ErrorCodeSpaceAddressDash, "The address cannot start or end with -.", nil)
	}
	return nil
}

// ValidateName trims a space's name and returns it, or the reason it breaks
// the rules: 1 to 100 characters.
func ValidateName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", apierror.New(generated.ErrorCodeSpaceNameRequired, "Name is required", nil)
	}
	if utf8.RuneCountInString(name) > MaxNameLength {
		return "", apierror.New(generated.ErrorCodeSpaceNameTooLong, fmt.Sprintf("Name needs at most %d characters.", MaxNameLength), apierror.Params{"max": MaxNameLength})
	}
	return name, nil
}
