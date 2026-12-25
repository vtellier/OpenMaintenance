package logic

import (
	"slices"
	"testing"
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

// Issue #318, review: an accent written as a combining mark folds like a
// precomposed one, in the row and in the query, and a Hangul syllable keeps
// all its jamo — two different syllables never fold to the same form.
func TestNormalizeFoldsDecomposedAccentsAndHangul(t *testing.T) {
	tests := []struct {
		in   string
		want string
	}{
		{"He\u0301lice", "helice"},
		{"he\u0301lice", "helice"},
		{"Hélice", "helice"},
		{"하나", "하나"},
		{"한눈", "한눈"},
	}
	for _, tt := range tests {
		t.Run(tt.in, func(t *testing.T) {
			if got := Normalize(tt.in); got != tt.want {
				t.Errorf("Normalize(%q) = %q, want %q", tt.in, got, tt.want)
			}
		})
	}
}

// The map back to the original text, one entry per folded rune: the index
// of the rune of the original it comes from. A combining mark leaves no
// entry of its own, and a Hangul syllable's jamo all point at the syllable,
// so the passage cuts the original text where the match was found.
func TestNormalizeMappedOrigins(t *testing.T) {
	tests := []struct {
		in      string
		want    string
		origins []int
	}{
		{"Hélice", "helice", []int{0, 1, 2, 3, 4, 5}},
		{"He\u0301lice", "helice", []int{0, 1, 3, 4, 5, 6}},
		{"한눈", "한눈", []int{0, 0, 0, 1, 1, 1}},
		{"Oil change", "oil change", []int{0, 1, 2, 3, 4, 5, 6, 7, 8, 9}},
	}
	for _, tt := range tests {
		t.Run(tt.in, func(t *testing.T) {
			got, origins := normalizeMapped(tt.in)
			if got != tt.want || !slices.Equal(origins, tt.origins) {
				t.Errorf("normalizeMapped(%q) = %q, %v, want %q, %v", tt.in, got, origins, tt.want, tt.origins)
			}
		})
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
			name:          "a combining accent in the row folds away",
			query:         "helice",
			rowName:       "He\u0301lice manual.pdf",
			wantMatched:   true,
			wantNameMatch: true,
		},
		{
			name:          "a precomposed query finds a decomposed row",
			query:         "hélice",
			rowName:       "He\u0301lice",
			wantMatched:   true,
			wantNameMatch: true,
		},
		{
			name:          "a decomposed query finds a precomposed row",
			query:         "he\u0301lice",
			rowName:       "Hélice",
			wantMatched:   true,
			wantNameMatch: true,
		},
		{
			name:          "two different Hangul syllables do not match",
			query:         "하나",
			rowName:       "한눈",
			wantMatched:   false,
			wantNameMatch: false,
		},
		{
			name:          "a Hangul syllable matches its own text",
			query:         "한",
			rowName:       "한눈",
			wantMatched:   true,
			wantNameMatch: true,
		},
		{
			name:          "the same Hangul word matches itself",
			query:         "하나",
			rowName:       "하나",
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
