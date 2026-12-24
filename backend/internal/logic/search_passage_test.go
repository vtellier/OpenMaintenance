package logic

import (
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #318: the passage of a search row is the text around the first
// match, cut to about 100 characters, in pieces that mark the matched words
// so no client works out positions (doc/gui/search.md, "API").

func piecesText(pieces []models.SearchPiece) string {
	var b strings.Builder
	for _, p := range pieces {
		b.WriteString(p.Text)
	}
	return b.String()
}

func TestPassageMarksTheMatchedWords(t *testing.T) {
	tests := []struct {
		name   string
		query  string
		fields []string
		want   []models.SearchPiece
	}{
		{
			name:   "the whole short text, the match marked",
			query:  "oil",
			fields: []string{"Oil change"},
			want: []models.SearchPiece{
				{Text: "Oil", Match: true},
				{Text: " change", Match: false},
			},
		},
		{
			name:   "the original text keeps its capitals and accents",
			query:  "helice",
			fields: []string{"La Hélice"},
			want: []models.SearchPiece{
				{Text: "La ", Match: false},
				{Text: "Hélice", Match: true},
			},
		},
		{
			name:   "every occurrence in the window is marked",
			query:  "oil",
			fields: []string{"Oil and oil"},
			want: []models.SearchPiece{
				{Text: "Oil", Match: true},
				{Text: " and ", Match: false},
				{Text: "oil", Match: true},
			},
		},
		{
			name:   "the first field that holds a word gives the passage",
			query:  "filt",
			fields: []string{"Oil change", "Replace the filter"},
			want: []models.SearchPiece{
				{Text: "Replace the ", Match: false},
				{Text: "filt", Match: true},
				{Text: "er", Match: false},
			},
		},
		{
			name:   "a word that is part of a longer one marks only its part",
			query:  "filt",
			fields: []string{"The filter"},
			want: []models.SearchPiece{
				{Text: "The ", Match: false},
				{Text: "filt", Match: true},
				{Text: "er", Match: false},
			},
		},
		{
			name:   "a combining accent stays in the marked piece, at its own position",
			query:  "helice",
			fields: []string{"He\u0301lice manual.pdf"},
			want: []models.SearchPiece{
				{Text: "He\u0301lice", Match: true},
				{Text: " manual.pdf", Match: false},
			},
		},
		{
			name:   "a decomposed query marks the precomposed text",
			query:  "he\u0301lice",
			fields: []string{"La Hélice"},
			want: []models.SearchPiece{
				{Text: "La ", Match: false},
				{Text: "Hélice", Match: true},
			},
		},
		{
			name:   "a Hangul syllable marks whole, jamo and all",
			query:  "한",
			fields: []string{"한눈"},
			want: []models.SearchPiece{
				{Text: "한", Match: true},
				{Text: "눈", Match: false},
			},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := Passage(tt.query, tt.fields...)
			if len(got) != len(tt.want) {
				t.Fatalf("Passage(%q, %v) = %v, want %v", tt.query, tt.fields, got, tt.want)
			}
			for i := range got {
				if got[i] != tt.want[i] {
					t.Errorf("Passage(%q, %v) piece %d = %+v, want %+v", tt.query, tt.fields, i, got[i], tt.want[i])
				}
			}
		})
	}
}

func TestPassageCutsAroundTheFirstMatch(t *testing.T) {
	// 200 characters, the match at 150: the window holds the 100 characters
	// ending at the text's end, match included.
	long := strings.Repeat("a", 150) + "oil" + strings.Repeat("b", 47)
	got := Passage("oil", long)
	if n := utf8.RuneCountInString(piecesText(got)); n != 100 {
		t.Errorf("passage holds %d characters, want about 100", n)
	}
	want := []models.SearchPiece{
		{Text: strings.Repeat("a", 50), Match: false},
		{Text: "oil", Match: true},
		{Text: strings.Repeat("b", 47), Match: false},
	}
	if len(got) != len(want) {
		t.Fatalf("Passage = %v, want %v", got, want)
	}
	for i := range got {
		if got[i] != want[i] {
			t.Errorf("piece %d = %+v, want %+v", i, got[i], want[i])
		}
	}

	// A match near the start keeps the window at the text's start.
	early := "x oil " + strings.Repeat("y", 193)
	got = Passage("oil", early)
	if piecesText(got) != early[:100] {
		t.Errorf("passage = %q, want the first 100 characters %q", piecesText(got), early[:100])
	}
}

// Issue #318, review: a word cut by the edge of the passage marks its
// visible part, not nothing.
func TestPassageMarksTheVisiblePartOfACutWord(t *testing.T) {
	// 151 characters, the first match at 40: the window is [0, 100). The
	// second "oil" starts at 98 and runs past the window's end: its visible
	// part, "oi", is marked.
	text := strings.Repeat("a", 40) + "oil" + strings.Repeat("b", 55) + "oil" + strings.Repeat("c", 50)
	got := Passage("oil", text)
	want := []models.SearchPiece{
		{Text: strings.Repeat("a", 40), Match: false},
		{Text: "oil", Match: true},
		{Text: strings.Repeat("b", 55), Match: false},
		{Text: "oi", Match: true},
	}
	if len(got) != len(want) {
		t.Fatalf("Passage = %v, want %v", got, want)
	}
	for i := range got {
		if got[i] != want[i] {
			t.Errorf("piece %d = %+v, want %+v", i, got[i], want[i])
		}
	}
}

func TestPassageNilWhenNothingMatches(t *testing.T) {
	if got := Passage("gearbox", "Oil change", "Replace the filter"); got != nil {
		t.Errorf("Passage = %v, want nil", got)
	}
	if got := Passage("   ", "Oil change"); got != nil {
		t.Errorf("Passage of an empty query = %v, want nil", got)
	}
	// Two different Hangul syllables fold to different forms.
	if got := Passage("하나", "한눈"); got != nil {
		t.Errorf("Passage of 하나 in 한눈 = %v, want nil", got)
	}
}
