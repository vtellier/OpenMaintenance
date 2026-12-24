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
}
