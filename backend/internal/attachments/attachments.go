// Package attachments owns the files users add to an equipment (documents)
// and the photos of a task and of an intervention: their rows in the
// attachment tables and their bytes under the files/ directory next to the
// database. No other package reads or writes either; see doc/file-storage.md
// and ADR 0004.
//
// It sits below package db and imports neither db nor the handlers; where the
// database and its files/ directory are is package filestore's to say. Anything
// that needs another table — whether an owner exists, which equipment an
// intervention belongs to — is the caller's to settle before naming an Owner.
// The one exception is CountByOwner, which finds the owners of a space itself
// (Kind.ownersInSpace).
package attachments

import (
	"errors"
	"fmt"
	"mime"
	"strconv"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

const (
	// maxDocumentSize is the largest document accepted, in bytes (50 MB):
	// enough for real equipment manuals, which run to tens of MB.
	maxDocumentSize = 50 << 20
	// maxPhotoSize is the largest photo accepted, in bytes (10 MB).
	maxPhotoSize = 10 << 20
)

// Kind describes one kind of attachment. The kinds differ only by data: their
// table, their directory, their cap, the types they allow and how they are
// served.
type Kind struct {
	table       string // attachment table
	ownerColumn string // the table's column holding the owner's id
	// ownersInSpace selects the ids of the owners that are in a space, given
	// its id: owners reach it through their equipment (schema 13).
	ownersInSpace string
	maxSize       int64 // largest accepted size, in bytes
	// types maps each allowed MIME type, sniffed from the leading bytes, to
	// the stored extension. Nil allows any type and keeps the extension of the
	// original name.
	types       map[string]string
	typeRefusal *apierror.Error // the reason given when the sniffed type is not allowed
	inline      bool            // served inline rather than downloaded
	// photo marks a photo kind: the server makes small copies of it
	// (doc/file-storage.md, "Small copies of photos").
	photo bool
	// convertsHEIF marks a kind that accepts a HEIC or AVIF photo (#363): a
	// HEVC-coded HEIF upload, told from its ftyp box, is converted to a
	// JPEG on arrival and only the JPEG is kept (doc/file-storage.md,
	// "HEIC and AVIF photos").
	convertsHEIF bool
	// dir is the directory, relative to the base directory, holding the
	// attachments of one owner.
	dir func(equipmentID, ownerID int) string
	// uploadKeyColumn names the column holding the browser's random upload
	// key (#363), empty for the kinds that carry none: only an intervention
	// photo has one, so Log work's Try again can compare keys.
	uploadKeyColumn string
	// ordered marks a kind whose attachments have an order chosen by the
	// user and at most one main one: the columns position and is_main (#365).
	ordered bool
}

// Document is a file attached to an equipment: any type, downloaded under its
// original name.
var Document = &Kind{
	table:         "equipment_files",
	ownerColumn:   "equipment_id",
	ownersInSpace: `SELECT id FROM equipments WHERE space_id = ?`,
	maxSize:       maxDocumentSize,
	inline:        false,
	dir: func(equipmentID, _ int) string {
		return equipmentDir(equipmentID) + "/files"
	},
}

// photoTypes are the types of the photos of an intervention and of a task.
var photoTypes = map[string]string{
	"image/jpeg": ".jpg",
	"image/png":  ".png",
	"image/webp": ".webp",
	"image/gif":  ".gif",
}

var photoTypeRefusal = apierror.New(generated.ErrorCodePhotoTypeNotAllowed,
	"only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed", nil)

// photoUnreadableReason is the refusal of a photo that cannot be decoded
// (#363): a truncated file, random bytes behind a valid ftyp box, a panic
// in the decoder.
var photoUnreadableReason = apierror.New(generated.ErrorCodePhotoUnreadable, "this photo could not be read", nil)

// Photo is an image attached to an intervention, served inline so it can be
// displayed.
var Photo = &Kind{
	table:           "intervention_files",
	ownerColumn:     "intervention_id",
	ownersInSpace:   `SELECT id FROM interventions WHERE equipment_id IN (SELECT id FROM equipments WHERE space_id = ?)`,
	maxSize:         maxPhotoSize,
	types:           photoTypes,
	typeRefusal:     photoTypeRefusal,
	inline:          true,
	photo:           true,
	convertsHEIF:    true,
	uploadKeyColumn: "upload_key",
	dir: func(equipmentID, interventionID int) string {
		return equipmentDir(equipmentID) + "/interventions/" + strconv.Itoa(interventionID)
	},
}

// TaskPhoto is an image attached to a task (#26): the same cap, types and
// inline serving as an intervention's photo.
var TaskPhoto = &Kind{
	table:         "task_files",
	ownerColumn:   "task_id",
	ownersInSpace: `SELECT id FROM tasks WHERE equipment_id IN (SELECT id FROM equipments WHERE space_id = ?)`,
	maxSize:       maxPhotoSize,
	types:         photoTypes,
	typeRefusal:   photoTypeRefusal,
	inline:        true,
	photo:         true,
	convertsHEIF:  true,
	dir: func(equipmentID, taskID int) string {
		return equipmentDir(equipmentID) + "/tasks/" + strconv.Itoa(taskID)
	},
}

// EquipmentPhoto is a photo of an equipment's own (#315), any number of them
// in an order, one of them the main one or none (#365): the same cap, types
// and inline serving as the photos of a task and of an intervention.
var EquipmentPhoto = &Kind{
	table:         "equipment_photos",
	ownerColumn:   "equipment_id",
	ownersInSpace: `SELECT id FROM equipments WHERE space_id = ?`,
	maxSize:       maxPhotoSize,
	types:         photoTypes,
	typeRefusal:   photoTypeRefusal,
	inline:        true,
	photo:         true,
	convertsHEIF:  true,
	ordered:       true,
	dir: func(equipmentID, _ int) string {
		return equipmentDir(equipmentID) + "/photo"
	},
}

// equipmentDir is the directory, relative to the base directory, holding
// everything attached under an equipment: its documents and the photos of its
// tasks and interventions.
func equipmentDir(equipmentID int) string {
	return "files/equipments/" + strconv.Itoa(equipmentID)
}

// MaxSize is the largest file of this kind accepted, in bytes.
func (k *Kind) MaxSize() int64 { return k.maxSize }

// columns are the columns a listing reads of a row of this kind, as Store.scan
// reads them.
func (k *Kind) columns() string {
	columns := "file_path, original_name, uploaded_at"
	if k.uploadKeyColumn != "" {
		columns += ", " + k.uploadKeyColumn
	}
	if k.ordered {
		columns += ", is_main, copied_from"
	}
	return columns
}

// order is the column the attachments of an owner are listed by.
func (k *Kind) order() string {
	if k.ordered {
		return "position"
	}
	return "uploaded_at"
}

// TooLarge is the refusal for a file over the kind's cap. It is built from the
// cap, so the number in the message cannot drift from it.
func (k *Kind) TooLarge() error {
	return refusal{ErrTooLarge, apierror.New(generated.ErrorCodeFileTooLarge,
		fmt.Sprintf("file exceeds the %d MB limit", k.maxSize>>20), apierror.Params{"max": k.maxSize >> 20})}
}

// disposition is the Content-Disposition a file of this kind is served with.
func (k *Kind) disposition(originalName string) string {
	if k.inline {
		return "inline"
	}
	return fmt.Sprintf("attachment; filename=%q", originalName)
}

// cacheControl is the Cache-Control a file of this kind is served with: a
// photo may be kept by browsers, an address always naming the same image
// (doc/file-storage.md, "Small copies of photos"). Other kinds answer none.
func (k *Kind) cacheControl() string {
	if k.photo {
		return "private, max-age=31536000, immutable"
	}
	return ""
}

// mediaType is a sniffed type stripped of its parameters.
func mediaType(mimeType string) string {
	m, _, err := mime.ParseMediaType(mimeType)
	if err != nil {
		return mimeType
	}
	return m
}

// IsPDF reports whether a file whose sniffed type is mimeType is a PDF.
func IsPDF(mimeType string) bool {
	return mediaType(mimeType) == "application/pdf"
}

// InlineOnView reports whether a file whose sniffed type is mimeType may be
// served inline when a document request asks for it (?view=1, doc/
// file-storage.md, "Opening a document in the browser"): a PDF or one of the
// four photo types. Anything else — an HTML or SVG file above all — stays a
// download, whatever the parameter: served from the app's own address, it
// could act as the signed-in user.
func InlineOnView(mimeType string) bool {
	m := mediaType(mimeType)
	if m == "application/pdf" {
		return true
	}
	_, ok := photoTypes[m]
	return ok
}

// Owner names whose attachments a call is about: a kind and the id of the
// entity that owns them, plus the equipment their directory is kept under.
// The caller builds it once it has checked that the owner exists.
type Owner struct {
	kind        *Kind
	id          int
	equipmentID int
}

// EquipmentDocuments names the documents of an equipment.
func EquipmentDocuments(equipmentID int) Owner {
	return Owner{kind: Document, id: equipmentID, equipmentID: equipmentID}
}

// EquipmentPhotoOwner names the photos of an equipment's own, kept under the
// equipment itself.
func EquipmentPhotoOwner(equipmentID int) Owner {
	return Owner{kind: EquipmentPhoto, id: equipmentID, equipmentID: equipmentID}
}

// InterventionPhotos names the photos of an intervention, kept under the
// equipment it belongs to.
func InterventionPhotos(equipmentID, interventionID int) Owner {
	return Owner{kind: Photo, id: interventionID, equipmentID: equipmentID}
}

// TaskPhotos names the photos of a task, kept under the equipment it belongs
// to. A task never changes equipment, so the directory never moves.
func TaskPhotos(equipmentID, taskID int) Owner {
	return Owner{kind: TaskPhoto, id: taskID, equipmentID: equipmentID}
}

// dir is the directory holding the owner's attachments, relative to the base
// directory, e.g. files/equipments/12/interventions/42.
func (o Owner) dir() string {
	return o.kind.dir(o.equipmentID, o.id)
}

// path is the stored relative path of the owner's attachment named name.
func (o Owner) path(name string) string {
	return o.dir() + "/" + name
}

// Attachment is one attached file as callers see it.
type Attachment struct {
	Name         string // stored name, unique, used to address it
	OriginalName string // the name it was uploaded under
	Size         int64  // in bytes, read from disk; 0 when missing
	MimeType     string // sniffed from the file's leading bytes
	UploadedAt   time.Time
	Missing      bool    // its row exists but its file is gone from disk
	UploadKey    *string // the browser's random key (#363); nil for kinds without the column
	Main         bool    // the main one of its owner (#365); read by the listings of an ordered kind
	// CopiedFrom is the stored name of the attachment this one is a copy of
	// (#365), empty for an upload; read by the listings of an ordered kind. The
	// original may be gone since.
	CopiedFrom string
}

// Download is what serving an attachment needs.
type Download struct {
	Path         string // absolute path of the file on disk
	MimeType     string
	Disposition  string // the Content-Disposition header value
	CacheControl string // the Cache-Control header value, empty for none
}

var (
	// ErrTooLarge reports a file over its kind's cap.
	ErrTooLarge = errors.New("attachment too large")
	// ErrNotAllowed reports a file whose sniffed type its kind does not allow.
	ErrNotAllowed = errors.New("attachment type not allowed")
	// ErrUnreadable reports a photo that cannot be decoded (#363).
	ErrUnreadable = errors.New("attachment could not be read")
	// ErrNotFound reports an attachment with no row for its owner, or whose
	// file is gone from disk when it is to be served.
	ErrNotFound = apierror.New(generated.ErrorCodeFileNotFound, "File not found", nil)
)

// refusal is an upload refused for a reason the user can act on. Its message
// is that reason; errors.Is matches it against ErrTooLarge, ErrNotAllowed or
// ErrUnreadable.
type refusal struct {
	kind   error
	reason *apierror.Error
}

func (r refusal) Error() string        { return r.reason.Error() }
func (r refusal) Is(target error) bool { return target == r.kind }
func (r refusal) Unwrap() error        { return r.reason }
