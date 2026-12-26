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

// SearchItem is one row of a search answer: what its row shows and what opens
// it (doc/gui/search.md, "API"). It mirrors generated.SearchItem field for
// field — the models package does not import the generated code — and the
// openapi schema is the contract between the two.
type SearchItem struct {
	// ID is the row's id: a task's, an equipment's, an intervention's.
	// Absent for a document, which URL names.
	ID int `json:"id,omitempty"`
	// URL is a document's address, what its row opens. Present for a document
	// only.
	URL  string `json:"url,omitempty"`
	Name string `json:"name"`
	// EquipmentID and EquipmentName name the row's equipment, absent on an
	// equipment's own row.
	EquipmentID   int    `json:"equipment_id,omitempty"`
	EquipmentName string `json:"equipment_name,omitempty"`
	// PhotoURL is the address of the row's picture, absent when there is none.
	PhotoURL string `json:"photo_url,omitempty"`
	// Icon is the equipment's emoji, what the row shows when it has no
	// picture (doc/gui/photos.md, "Main photo"): an equipment's own
	// row, a task's or a document's whose equipment has no main photo. Absent
	// when the row shows a photo, and on a past work's row, whose picture
	// is a check mark.
	Icon string `json:"icon,omitempty"`
	// MimeType and FileMissing are a document's own, so its row opens it as
	// from its equipment (doc/gui/photos.md, "Documents"): the type sniffed
	// from the file's leading bytes, and whether the file is gone from the
	// server. Absent on the other rows.
	MimeType    string `json:"mime_type,omitempty"`
	FileMissing bool   `json:"file_missing,omitempty"`
	// The task's computed due fields, on a task's row only.
	DueStatus    string   `json:"due_status,omitempty"`
	Missing      []string `json:"missing,omitempty"`
	NextDueDate  string   `json:"next_due_date,omitempty"`
	NextDueHours *float64 `json:"next_due_hours,omitempty"`
	DueTrigger   string   `json:"due_trigger,omitempty"`
	DueInDays    *int     `json:"due_in_days,omitempty"`
	DueInHours   *float64 `json:"due_in_hours,omitempty"`
	Urgency      *float64 `json:"urgency,omitempty"`
	// Date is a past work's day, on an intervention's row only.
	Date string `json:"date,omitempty"`
	// DecommissionedAt is the decommissioning date of the row's equipment,
	// present when it is out of service: the row is marked "Out of service".
	DecommissionedAt *string `json:"decommissioned_at,omitempty"`
	// Passage is the text around the first match, in pieces that mark the
	// matched words.
	Passage []SearchPiece `json:"passage"`
}

// SearchSection is one section of a search answer: the total of its matching
// rows and the first of them (doc/gui/search.md, "API").
type SearchSection struct {
	Total int          `json:"total"`
	Items []SearchItem `json:"items"`
}

// SearchResults is the answer of a space's search, in four sections
// (doc/gui/search.md, "API").
type SearchResults struct {
	Tasks         SearchSection `json:"tasks"`
	Equipments    SearchSection `json:"equipments"`
	Documents     SearchSection `json:"documents"`
	Interventions SearchSection `json:"interventions"`
}
