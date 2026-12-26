package models

import "time"

// File is an attached file as the API answers it (doc/file-storage.md,
// "File object"). It mirrors generated.FileInfo field for field — the models
// package does not import the generated code — and the openapi schema is the
// contract between the two: an answer that decodes as one decodes as the other.
type File struct {
	Name         string    `json:"name"`
	OriginalName string    `json:"original_name"`
	Size         int64     `json:"size"`
	MimeType     string    `json:"mime_type"`
	UploadedAt   time.Time `json:"uploaded_at"`
	Url          string    `json:"url"`
	Missing      bool      `json:"missing"`
	UploadKey    *string   `json:"upload_key"`
}

// PhotoSource names where a photo of an equipment comes from, as its photos
// list answers it (doc/file-storage.md, "All the photos of an equipment").
// It mirrors generated.PhotoSource field for field — the models package does
// not import the generated code — and the openapi schema is the contract
// between the two.
type PhotoSource struct {
	// Type is "equipment", "task" or "intervention".
	Type string `json:"type"`
	ID   int    `json:"id"`
	// Name is the task's name, the one-off repair's label or the equipment's
	// name; Date the intervention's day. Absent when the source has none.
	Name string `json:"name,omitempty"`
	Date string `json:"date,omitempty"`
}

// SourcedFile is a File with the source it comes from, whether it is the
// equipment's main photo and, for a copy whose original is still there, the
// original's source: one item of an equipment's photos list. It mirrors
// generated.EquipmentPhoto field for field, the openapi schema being the
// contract between the two.
type SourcedFile struct {
	File
	Source     PhotoSource  `json:"source"`
	Main       bool         `json:"main"`
	CopiedFrom *PhotoSource `json:"copied_from,omitempty"`
}
