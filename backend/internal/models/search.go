package models

// SearchPiece is one piece of a search passage: the text to show, and
// whether it matches the query's words, so the client highlights it without
// working out positions (doc/gui/search.md, "API"). It mirrors
// generated.SearchPiece field for field — the models package does not import
// the generated code — and the openapi schema is the contract between the two.
type SearchPiece struct {
	Text  string `json:"text"`
	Match bool   `json:"match"`
}
