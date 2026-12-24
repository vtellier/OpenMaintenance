package logic

import (
	"testing"
	"unicode/utf8"
)

// Issue #318: the search of a space matches without capitals or accents,
// needs every word of the query in any of the row's fields, accepts a word
// that is part of a longer one, and ranks the rows whose name matches first
// (doc/gui/search.md, "What it searches", "Results").

func TestNormalizeFoldsCapitalsAndAccents(t *testing.T) {
	tests := []struct {
		in   string
		want string
	}{
		{"Oil change", "oil change"},
		{"Hélice", "helice"},
		{"ÉLÉPHANT", "elephant"},
		{"hélìce", "helice"},
		{"Already low", "already low"},
		{"", ""},
	}
	for _, tt := range tests {
		t.Run(tt.in, func(t *testing.T) {
			if got := Normalize(tt.in); got != tt.want {
				t.Errorf("Normalize(%q) = %q, want %q", tt.in, got, tt.want)
			}
		})
	}
}

// A position in the normalized text is the same position in the original:
// the passage cuts the original text at the positions the match found.
func TestNormalizeKeepsOneRunePerRune(t *testing.T) {
	for _, s := range []string{"Hélice", "ÉLÉPHANT à Noël", "Oil change", "œuf"} {
		if got, want := utf8.RuneCountInString(Normalize(s)), utf8.RuneCountInString(s); got != want {
			t.Errorf("Normalize(%q) has %d runes, want %d (one per rune of the original)", s, got, want)
		}
	}
}

func TestWordsSplitsAndNormalizes(t *testing.T) {
	tests := []struct {
		query string
		want  []string
	}{
		{"Oil filter", []string{"oil", "filter"}},
		{"  Hélice   pompes  ", []string{"helice", "pompes"}},
		{"", nil},
		{"   ", nil},
	}
	for _, tt := range tests {
		t.Run(tt.query, func(t *testing.T) {
			got := Words(tt.query)
			if len(got) != len(tt.want) {
				t.Fatalf("Words(%q) = %v, want %v", tt.query, got, tt.want)
			}
			for i := range got {
				if got[i] != tt.want[i] {
					t.Errorf("Words(%q) = %v, want %v", tt.query, got, tt.want)
				}
			}
		})
	}
}

func TestMatch(t *testing.T) {
	tests := []struct {
		name          string
		query         string
		rowName       string
		fields        []string
		wantMatched   bool
		wantNameMatch bool
	}{
		{
			name:          "capitals do not matter",
			query:         "oil",
			rowName:       "Oil change",
			wantMatched:   true,
			wantNameMatch: true,
		},
		{
			name:          "accents do not matter, in the row or in the query",
			query:         "helice",
			rowName:       "Hélice",
			wantMatched:   true,
			wantNameMatch: true,
		},
		{
			name:          "accents in the query too",
			query:         "hÉlice",
			rowName:       "helice",
			wantMatched:   true,
			wantNameMatch: true,
		},
		{
			name:          "every word in any field, in any order",
			query:         "filter oil",
			rowName:       "Oil change",
			fields:        []string{"Replace the filter"},
			wantMatched:   true,
			wantNameMatch: false,
		},
		{
			name:          "a word can be part of a longer one",
			query:         "filt",
			rowName:       "Oil change",
			fields:        []string{"Replace the filter"},
			wantMatched:   true,
			wantNameMatch: false,
		},
		{
			name:          "a word left out means no match",
			query:         "oil gearbox",
			rowName:       "Oil change",
			fields:        []string{"Replace the filter"},
			wantMatched:   false,
			wantNameMatch: false,
		},
		{
			name:          "a word spread over two fields matches no field",
			query:         "gefilt",
			rowName:       "Oil change",
			fields:        []string{"Replace the filter"},
			wantMatched:   false,
			wantNameMatch: false,
		},
		{
			name:          "the name matches when every word is in it",
			query:         "oil change",
			rowName:       "Oil change",
			fields:        []string{"Replace the filter"},
			wantMatched:   true,
			wantNameMatch: true,
		},
		{
			name:          "the name does not match when a word is only in another field",
			query:         "oil filter",
			rowName:       "Oil change",
			fields:        []string{"Replace the filter"},
			wantMatched:   true,
			wantNameMatch: false,
		},
		{
			name:          "several fields, the word in the last one",
			query:         "winches",
			rowName:       "Engine",
			fields:        []string{"Diesel engine", "Winches and windlass"},
			wantMatched:   true,
			wantNameMatch: false,
		},
		{
			name:          "no words means no match",
			query:         "   ",
			rowName:       "Oil change",
			wantMatched:   false,
			wantNameMatch: false,
		},
		{
			name:          "an empty name matches no word",
			query:         "oil",
			rowName:       "",
			fields:        []string{"Oil change"},
			wantMatched:   true,
			wantNameMatch: false,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			matched, nameMatch := Match(tt.query, tt.rowName, tt.fields...)
			if matched != tt.wantMatched || nameMatch != tt.wantNameMatch {
				t.Errorf("Match(%q, %q, %v) = (%v, %v), want (%v, %v)",
					tt.query, tt.rowName, tt.fields, matched, nameMatch, tt.wantMatched, tt.wantNameMatch)
			}
		})
	}
}
