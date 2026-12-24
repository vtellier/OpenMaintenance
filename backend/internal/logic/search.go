package logic

import (
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"

	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Normalize folds s to its search form: lower case, accents dropped
// (doc/gui/search.md, "What it searches"): "helice" finds "Hélice", written
// with one rune per letter or with a combining accent. A combining mark
// leaves no rune of its own, so a position in the result is a position in s
// except where s holds one; Passage reads the map normalizeMapped builds to
// cut the original text where the match was found.
func Normalize(s string) string {
	folded, _ := normalizeMapped(s)
	return folded
}

// normalizeMapped returns the search form of s and, for each rune of it, the
// index of the rune of s it comes from.
func normalizeMapped(s string) (string, []int) {
	original := []rune(s)
	folded := make([]rune, 0, len(original))
	origins := make([]int, 0, len(original))
	for i, r := range original {
		for _, d := range normalizeRune(r) {
			folded = append(folded, d)
			origins = append(origins, i)
		}
	}
	return string(folded), origins
}

// normalizeRune returns the search form of one rune: its canonical
// decomposition, lower case, the marks NFD splits off dropped. An accented
// letter gives its base letter ("é" gives "e"), a Hangul syllable all its
// jamo ("한" gives "한") — keeping only the first would fold different
// syllables to the same form — and a combining mark nothing at all.
func normalizeRune(r rune) []rune {
	var out []rune
	for _, d := range norm.NFD.String(string(r)) {
		if !unicode.Is(unicode.Mn, d) {
			out = append(out, unicode.ToLower(d))
		}
	}
	return out
}

// Words splits a query into the words to look for, normalized.
func Words(query string) []string {
	return strings.Fields(Normalize(query))
}

// Match reports whether a row matches the query: every word of it appears in
// at least one of the row's texts — the name or one of the other fields — as
// part of a longer word too, in any order (doc/gui/search.md, "What it
// searches"). nameMatch reports whether every word appears in the name
// itself: the rows whose name matches come first in the results.
func Match(query string, name string, fields ...string) (matched, nameMatch bool) {
	words := Words(query)
	if len(words) == 0 {
		return false, false
	}
	texts := make([]string, 0, len(fields)+1)
	texts = append(texts, Normalize(name))
	for _, f := range fields {
		texts = append(texts, Normalize(f))
	}
	nameMatch = true
	for _, w := range words {
		inName := strings.Contains(texts[0], w)
		if !inName {
			nameMatch = false
		}
		found := inName
		for _, text := range texts[1:] {
			if strings.Contains(text, w) {
				found = true
				break
			}
		}
		if !found {
			return false, false
		}
	}
	return true, nameMatch
}

// The size of a passage and the context it keeps before the first match
// (doc/gui/search.md, "API": "cut to about 100 characters around the first
// match").
const (
	passageLength  = 100
	passageContext = 40
)

// Passage returns the passage of a matching row: the first of its texts that
// holds a word of the query, cut to about 100 characters around the first
// match, in pieces that mark the matched words so the client highlights them
// without working out positions (doc/gui/search.md, "API"). The pieces hold
// the original text, capitals and accents included. Nil when no text holds a
// word.
func Passage(query string, fields ...string) []models.SearchPiece {
	words := Words(query)
	if len(words) == 0 {
		return nil
	}
	for _, field := range fields {
		original := []rune(field)
		normalized, origins := normalizeMapped(field)
		folded := []rune(normalized)
		first := -1
		for _, w := range words {
			if i := indexRunes(folded, []rune(w)); i >= 0 && (first < 0 || i < first) {
				first = i
			}
		}
		if first < 0 {
			continue
		}
		// The window is cut in the original text, around the first match's
		// position in it.
		start, end := 0, len(original)
		if len(original) > passageLength {
			start = origins[first] - passageContext
			if start < 0 {
				start = 0
			}
			if start+passageLength > len(original) {
				start = len(original) - passageLength
			}
			end = start + passageLength
		}
		// Mark the part of the window each occurrence of a word covers: an
		// occurrence cut by the window's edge marks its visible part.
		marked := make([]bool, end-start)
		for _, w := range words {
			wr := []rune(w)
			for i := 0; i+len(wr) <= len(folded); i++ {
				if !runesEqualAt(folded, i, wr) {
					continue
				}
				from, to := origins[i], origins[i+len(wr)-1]+1
				if from < start {
					from = start
				}
				if to > end {
					to = end
				}
				for k := from; k < to; k++ {
					marked[k-start] = true
				}
			}
		}
		pieces := make([]models.SearchPiece, 0, 8)
		for i := start; i < end; {
			j := i
			for j < end && marked[j-start] == marked[i-start] {
				j++
			}
			pieces = append(pieces, models.SearchPiece{Text: string(original[i:j]), Match: marked[i-start]})
			i = j
		}
		return pieces
	}
	return nil
}

// indexRunes returns the rune index of the first occurrence of needle in
// haystack, or -1.
func indexRunes(haystack, needle []rune) int {
	if len(needle) == 0 || len(needle) > len(haystack) {
		return -1
	}
	for i := 0; i+len(needle) <= len(haystack); i++ {
		if runesEqualAt(haystack, i, needle) {
			return i
		}
	}
	return -1
}

// runesEqualAt reports whether needle matches haystack starting at i.
func runesEqualAt(haystack []rune, i int, needle []rune) bool {
	for k, r := range needle {
		if haystack[i+k] != r {
			return false
		}
	}
	return true
}
