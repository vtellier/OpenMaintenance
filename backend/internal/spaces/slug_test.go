package spaces

import (
	"strings"
	"testing"
)

// Issue #233: a slug is made from the name: lower case, accents dropped,
// every run of other characters one "-", cut to 40, "space" when nothing is
// left (doc/spaces.md, "Name and slug").
func TestSlugFromName(t *testing.T) {
	tests := []struct {
		name, want string
	}{
		{"Our boat", "our-boat"},
		{"Été", "ete"},
		{"  Brother's   house!! ", "brother-s-house"},
		{"Straße Œuvre", "strasse-oeuvre"},
		{"Boat 2", "boat-2"},
		{"🚤🚤", "space"},
		{"", "space"},
		{"---", "space"},
		{"A", "space"}, // one character is not a slug: 2 to 40
		{strings.Repeat("a", 60), strings.Repeat("a", 40)},
		{strings.Repeat("a", 39) + " b", strings.Repeat("a", 39)}, // cut at the dash: no trailing "-"
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := SlugFromName(tt.name); got != tt.want {
				t.Errorf("SlugFromName(%q) = %q, want %q", tt.name, got, tt.want)
			}
		})
	}
}

// Issue #233: "-2", "-3"... when the slug is taken, still within 40 characters.
func TestWithSuffix(t *testing.T) {
	long := strings.Repeat("a", 40)
	tests := []struct {
		base string
		n    int
		want string
	}{
		{"our-boat", 2, "our-boat-2"},
		{"our-boat", 13, "our-boat-13"},
		{long, 2, strings.Repeat("a", 38) + "-2"},
		{strings.Repeat("a", 37) + "-bc", 10, strings.Repeat("a", 37) + "-10"}, // 37+"-bc" cut to 37, then "-10"
	}
	for _, tt := range tests {
		if got := WithSuffix(tt.base, tt.n); got != tt.want || len(got) > 40 {
			t.Errorf("WithSuffix(%q, %d) = %q, want %q", tt.base, tt.n, got, tt.want)
		}
	}
}

// Issue #233: the rules of a slug someone types (doc/spaces.md): 2 to 40
// characters, a-z, 0-9 and "-", not at the start or the end.
func TestValidateSlug(t *testing.T) {
	tests := []struct {
		slug    string
		wantErr bool
	}{
		{"our-boat", false},
		{"ab", false},
		{"a-b", false},
		{"42", false},
		{strings.Repeat("a", 40), false},
		{"", true},
		{"a", true},
		{strings.Repeat("a", 41), true},
		{"-boat", true},
		{"boat-", true},
		{"Our-boat", true},
		{"our boat", true},
		{"our_boat", true},
		{"bâteau", true},
		{"our/boat", true},
	}
	for _, tt := range tests {
		t.Run(tt.slug, func(t *testing.T) {
			err := ValidateSlug(tt.slug)
			if (err != nil) != tt.wantErr {
				t.Errorf("ValidateSlug(%q) = %v, wantErr %v", tt.slug, err, tt.wantErr)
			}
			if err != nil && err.Error() == "" {
				t.Error("the error has no reason")
			}
		})
	}
}

// Issue #233: a name is trimmed, 1 to 100 characters.
func TestValidateName(t *testing.T) {
	if name, err := ValidateName("  Our boat \n"); err != nil || name != "Our boat" {
		t.Errorf("ValidateName = %q, %v; want the trimmed name", name, err)
	}
	if _, err := ValidateName("   "); err == nil || err.Error() != "Name is required" {
		t.Errorf("an empty name: got %v, want Name is required", err)
	}
	if _, err := ValidateName(strings.Repeat("é", 100)); err != nil {
		t.Errorf("100 characters are fine: %v", err)
	}
	if _, err := ValidateName(strings.Repeat("é", 101)); err == nil {
		t.Error("101 characters must be refused")
	}
}
