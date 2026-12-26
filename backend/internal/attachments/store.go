package attachments

import (
	"bytes"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"
)

// Store reads and writes the attachments of a database and of the files/
// directory under baseDir, the directory holding that database.
type Store struct {
	db      *sql.DB
	baseDir string
}

// New returns the store for the database db, whose files/ directory is under
// baseDir.
func New(db *sql.DB, baseDir string) *Store {
	return &Store{db: db, baseDir: baseDir}
}

// abs joins a stored relative path with the base directory.
func (s *Store) abs(relPath string) string {
	return filepath.Join(s.baseDir, filepath.FromSlash(relPath))
}

// Add stores the file read from src as a new attachment of o, under the
// original name it was uploaded with — a converted photo (#363) under that
// name's extension changed to .jpg. declaredSize is the size the upload
// announced; the cap is enforced on it first, then again while reading, so a
// lying announcement cannot exceed it. uploadKey is the browser's random key
// (#363), stored only for a kind that has the column; nil stores none. An
// attachment of an ordered kind goes at the end, and is the main one when o
// had none. A refused or failed upload leaves no file and no row behind.
func (s *Store) Add(o Owner, originalName string, declaredSize int64, src io.Reader, uploadKey *string) (Attachment, error) {
	st, err := s.stage(o, originalName, declaredSize, src)
	if err != nil {
		return Attachment{}, err
	}
	uploadedAt := time.Now()
	k := o.kind
	switch {
	case k.ordered:
		err = insertLast(s.db, o, st.relPath, st.originalName, uploadedAt, nil)
	case k.uploadKeyColumn != "":
		_, err = s.db.Exec(
			`INSERT INTO `+k.table+` (`+k.ownerColumn+`, file_path, original_name, uploaded_at, `+k.uploadKeyColumn+`)
			 VALUES (?, ?, ?, ?, ?)`,
			o.id, st.relPath, st.originalName, uploadedAt, uploadKey,
		)
	default:
		_, err = s.db.Exec(
			`INSERT INTO `+k.table+` (`+k.ownerColumn+`, file_path, original_name, uploaded_at)
			 VALUES (?, ?, ?, ?)`,
			o.id, st.relPath, st.originalName, uploadedAt,
		)
	}
	if err != nil {
		os.Remove(st.absPath)
		return Attachment{}, err
	}
	return s.attachment(st.relPath, st.originalName, uploadedAt, uploadKey), nil
}

// insertLast adds, through ex, the row of an attachment of an ordered kind at
// the end of o's: it is the main one when o had none at all. copiedFrom is the
// path of the attachment it is a copy of, nil for an upload. It is one
// statement, so two uploads at once take two places.
func insertLast(ex Execer, o Owner, relPath, originalName string, uploadedAt time.Time, copiedFrom *string) error {
	k := o.kind
	_, err := ex.Exec(
		`INSERT INTO `+k.table+` (`+k.ownerColumn+`, file_path, original_name, uploaded_at, position, is_main, copied_from)
		 SELECT ?, ?, ?, ?, COALESCE(MAX(position) + 1, 0), COUNT(*) = 0, ? FROM `+k.table+` WHERE `+k.ownerColumn+` = ?`,
		o.id, relPath, originalName, uploadedAt, copiedFrom, o.id,
	)
	return err
}

// staged is an upload validated against its kind's rules and written to disk
// under the owner's directory, flushed and closed, with no row yet pointing
// at it.
type staged struct {
	relPath string // relative to the base directory
	absPath string
	// originalName is the name to record in the row: the uploaded name,
	// or, for a converted photo (#363), its extension changed to .jpg.
	originalName string
}

// stage validates the file read from src against the kind's cap and allowed
// types, then writes it under a fresh random name in o's directory, flushed
// to disk. declaredSize is the size the upload announced; the cap is enforced
// on it first, then again while reading, so a lying announcement cannot
// exceed it. A refused or failed upload leaves no file behind.
func (s *Store) stage(o Owner, originalName string, declaredSize int64, src io.Reader) (staged, error) {
	k := o.kind
	if declaredSize > k.maxSize {
		return staged{}, k.TooLarge()
	}

	ext := filepath.Ext(originalName)
	if k.types != nil {
		// Sniff the type from the leading bytes, never from the name, and
		// refuse it before anything is written.
		head := make([]byte, 512)
		n, _ := io.ReadFull(src, head)
		head = head[:n]
		if allowed, ok := k.types[http.DetectContentType(head)]; ok {
			ext = allowed
			src = io.MultiReader(bytes.NewReader(head), src)
		} else if k.convertsHEIF {
			// Go's sniffing answers application/octet-stream for a HEIC or
			// an AVIF, so the ftyp box is read itself (#363): each is
			// converted to a JPEG, anything else is refused as today.
			coding, consumed := readFTYP(src, head)
			switch coding {
			case heifHEVC:
				return s.stageConverted(o, originalName, consumed, src, convertHEIC)
			case heifAV1:
				return s.stageConverted(o, originalName, consumed, src, convertAVIF)
			}
			return staged{}, refusal{ErrNotAllowed, k.typeRefusal}
		} else {
			return staged{}, refusal{ErrNotAllowed, k.typeRefusal}
		}
	}

	name, err := randomName()
	if err != nil {
		return staged{}, err
	}
	relPath := o.path(name + ext)
	absPath := s.abs(relPath)

	if err := os.MkdirAll(filepath.Dir(absPath), 0755); err != nil {
		return staged{}, err
	}
	dst, err := createFile(absPath)
	if err != nil {
		return staged{}, err
	}
	// +1 lets an over-cap body be told apart from one exactly at the cap.
	written, err := io.Copy(dst, io.LimitReader(src, k.maxSize+1))
	// Flush to disk and check the close before a row points at the file: a
	// failed last write may only show there (a full disk), leaving it
	// truncated.
	if err == nil {
		err = dst.Sync()
	}
	if cerr := dst.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		os.Remove(absPath)
		return staged{}, err
	}
	if written > k.maxSize {
		os.Remove(absPath)
		return staged{}, k.TooLarge()
	}
	return staged{relPath: relPath, absPath: absPath, originalName: originalName}, nil
}

// converter is convertHEIC or convertAVIF.
type converter func(data []byte, originalName string) ([]byte, string, error)

// readAndConvert reads a whole upload under the kind's cap and converts it,
// under the small copies' lock: one conversion at a time, and the uploads
// waiting for theirs are not read into memory yet (#363). The lock is held
// while src is read, so src must be an upload already received, as a parsed
// form is, never a connection.
func readAndConvert(k *Kind, originalName string, src io.Reader, convert converter) ([]byte, string, error) {
	copyMu.Lock()
	defer copyMu.Unlock()
	data, err := io.ReadAll(io.LimitReader(src, k.maxSize+1))
	if err != nil {
		return nil, "", err
	}
	if int64(len(data)) > k.maxSize {
		return nil, "", k.TooLarge()
	}
	return convert(data, originalName)
}

// stageConverted stores the JPEG a HEIC or AVIF upload converts to (#363): the
// upload read and converted, and the JPEG written under a fresh random name with a .jpg extension, flushed and closed as stage
// writes an upload. A refused or failed upload leaves no file behind.
func (s *Store) stageConverted(o Owner, originalName string, consumed []byte, src io.Reader, convert converter) (staged, error) {
	jpegBytes, name, err := readAndConvert(o.kind, originalName, io.MultiReader(bytes.NewReader(consumed), src), convert)
	if err != nil {
		return staged{}, err
	}

	storedName, err := randomName()
	if err != nil {
		return staged{}, err
	}
	relPath := o.path(storedName + ".jpg")
	absPath := s.abs(relPath)
	if err := os.MkdirAll(filepath.Dir(absPath), 0755); err != nil {
		return staged{}, err
	}
	dst, err := createFile(absPath)
	if err != nil {
		return staged{}, err
	}
	_, err = dst.Write(jpegBytes)
	if err == nil {
		err = dst.Sync()
	}
	if cerr := dst.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		os.Remove(absPath)
		return staged{}, err
	}
	return staged{relPath: relPath, absPath: absPath, originalName: name}, nil
}

// List returns the attachments of o, oldest upload first, or in their order
// for an ordered kind. An attachment whose file is gone from disk is kept and
// reported Missing.
func (s *Store) List(o Owner) ([]Attachment, error) {
	k := o.kind
	rows, err := s.db.Query(
		`SELECT `+k.columns()+` FROM `+k.table+`
		 WHERE `+k.ownerColumn+` = ? ORDER BY `+k.order(),
		o.id,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]Attachment, 0)
	for rows.Next() {
		a, err := s.scan(rows, k)
		if err != nil {
			return nil, err
		}
		list = append(list, a)
	}
	return list, rows.Err()
}

// scan reads the attachment of a row of kind k: its columns(), after the
// columns the caller scans into before.
func (s *Store) scan(rows *sql.Rows, k *Kind, before ...any) (Attachment, error) {
	var relPath, originalName string
	var uploadedAt time.Time
	var uploadKey *string
	var main bool
	var copiedFrom *string
	dest := append(before, &relPath, &originalName, &uploadedAt)
	if k.uploadKeyColumn != "" {
		dest = append(dest, &uploadKey)
	}
	if k.ordered {
		dest = append(dest, &main, &copiedFrom)
	}
	if err := rows.Scan(dest...); err != nil {
		return Attachment{}, err
	}
	a := s.attachment(relPath, originalName, uploadedAt, uploadKey)
	a.Main = main
	if copiedFrom != nil {
		a.CopiedFrom = path.Base(*copiedFrom)
	}
	return a, nil
}

// Open returns what serving the attachment of o named name needs. It answers
// ErrNotFound when o has no such attachment or its file is gone from disk.
func (s *Store) Open(o Owner, name string) (Download, error) {
	return s.open(o, name, "")
}

// OpenSized returns what serving the attachment of o named name at the
// requested size needs (doc/file-storage.md, "Small copies of photos"). A
// photo asked at a size is served as its small copy when one can be made —
// made on the first request, kept in cache/photos/ — and as the original
// otherwise: already smaller, over 50 megapixels, undecodable, or the copy
// cannot be written. Any other kind, and no size, is served as Open serves it.
func (s *Store) OpenSized(o Owner, name string, size Size) (Download, error) {
	return s.open(o, name, size)
}

// open is Open and OpenSized's work; see them.
func (s *Store) open(o Owner, name string, size Size) (Download, error) {
	relPath := o.path(name)
	originalName, err := s.originalName(o, relPath)
	if err != nil {
		return Download{}, ErrNotFound
	}
	abs := s.abs(relPath)
	if _, err := os.Stat(abs); err != nil {
		return Download{}, ErrNotFound
	}
	d := Download{
		Path:         abs,
		MimeType:     detectMime(abs),
		Disposition:  o.kind.disposition(originalName),
		CacheControl: o.kind.cacheControl(),
	}
	if size == "" || !o.kind.photo {
		return d, nil
	}
	if copy, ok := s.smallCopy(relPath, size); ok {
		d.Path = copy
		d.MimeType = "image/jpeg"
	}
	return d, nil
}

// Delete removes the attachment of o named name: its row, then its file. It
// answers ErrNotFound when o has no such attachment. A file already gone from
// disk is not an error, and a file that cannot be removed is only logged: the
// row is gone, so the attachment is. When the one deleted is the main one of
// an ordered kind, another takes over in the same transaction (deleteOrdered).
func (s *Store) Delete(o Owner, name string) error {
	k := o.kind
	relPath := o.path(name)
	if k.ordered {
		if err := s.inTx(func(tx *sql.Tx) error { return deleteOrdered(tx, o, relPath) }); err != nil {
			return err
		}
	} else {
		if _, err := s.originalName(o, relPath); err != nil {
			return ErrNotFound
		}
		if _, err := s.db.Exec(
			`DELETE FROM `+k.table+` WHERE `+k.ownerColumn+` = ? AND file_path = ?`,
			o.id, relPath,
		); err != nil {
			return err
		}
	}
	abs := s.abs(relPath)
	if err := os.Remove(abs); err != nil && !errors.Is(err, fs.ErrNotExist) {
		log.Printf("delete file %s: %v", abs, err)
	}
	s.removeCopies(relPath)
	return nil
}

// deleteOrdered deletes, in tx, the row of the attachment of o at relPath,
// of an ordered kind, and answers ErrNotFound when o has none there. When it
// was the main one, the next one in the order becomes it, or the first one
// when it was the last. The delete comes first: it takes the write lock before
// anything is read.
func deleteOrdered(tx *sql.Tx, o Owner, relPath string) error {
	k := o.kind
	var main bool
	var position int
	err := tx.QueryRow(
		`DELETE FROM `+k.table+` WHERE `+k.ownerColumn+` = ? AND file_path = ? RETURNING is_main, position`,
		o.id, relPath,
	).Scan(&main, &position)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil || !main {
		return err
	}
	// The ones after it sort first (position < ? is false), then the others.
	_, err = tx.Exec(
		`UPDATE `+k.table+` SET is_main = 1 WHERE file_path = (
			SELECT file_path FROM `+k.table+` WHERE `+k.ownerColumn+` = ? ORDER BY position < ?, position LIMIT 1)`,
		o.id, position,
	)
	return err
}

// Count returns the number of attachments of kind k owned by ownerID.
func (s *Store) Count(k *Kind, ownerID int) (int, error) {
	var n int
	err := s.db.QueryRow(
		`SELECT COUNT(*) FROM `+k.table+` WHERE `+k.ownerColumn+` = ?`, ownerID,
	).Scan(&n)
	return n, err
}

// CountByOwner returns the number of attachments of kind k keyed by owner id,
// in one query, for the owners in the space spaceID only: it never reads the
// attachments of the other spaces. Owners with none are absent.
func (s *Store) CountByOwner(k *Kind, spaceID int64) (map[int]int, error) {
	rows, err := s.db.Query(
		`SELECT `+k.ownerColumn+`, COUNT(*) FROM `+k.table+
			` WHERE `+k.ownerColumn+` IN (`+k.ownersInSpace+`) GROUP BY `+k.ownerColumn, spaceID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	counts := make(map[int]int)
	for rows.Next() {
		var id, n int
		if err := rows.Scan(&id, &n); err != nil {
			return nil, err
		}
		counts[id] = n
	}
	return counts, rows.Err()
}

// FirstPresentByOwner returns the stored name of the oldest attachment of
// each owner among ownerIDs whose file is on disk, keyed by owner id: the
// photo_url a task or an intervention answer carries (doc/data-model.md). An
// owner with no such attachment is absent. It is one query, oldest upload
// first as List answers, and one stat per attachment read until each
// owner's is found.
func (s *Store) FirstPresentByOwner(k *Kind, ownerIDs []int) (map[int]string, error) {
	first := make(map[int]string)
	if len(ownerIDs) == 0 {
		return first, nil
	}
	rows, err := s.db.Query(
		`SELECT `+k.ownerColumn+`, file_path FROM `+k.table+
			` WHERE `+k.ownerColumn+` IN (`+placeholders(len(ownerIDs))+`) ORDER BY uploaded_at`,
		ownerArgs(ownerIDs)...,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var id int
		var relPath string
		if err := rows.Scan(&id, &relPath); err != nil {
			return nil, err
		}
		if _, done := first[id]; done {
			continue
		}
		// The same test as List's Missing flag: absent only when the file
		// is gone from disk.
		if _, missing := statFile(s.abs(relPath)); !missing {
			first[id] = filepath.Base(relPath)
		}
	}
	return first, rows.Err()
}

// OwnedAttachment is an attachment with the id of the owner it belongs to.
type OwnedAttachment struct {
	OwnerID int
	Attachment
}

// ListByOwners returns the attachments of kind k owned by any of ownerIDs,
// ordered as List answers, each with its owner's id. An attachment whose file
// is gone from disk is kept and reported Missing. It is one query, whatever
// the number of owners.
func (s *Store) ListByOwners(k *Kind, ownerIDs []int) ([]OwnedAttachment, error) {
	return s.listByOwners(k, ownerIDs, "")
}

// MainPhotos returns the main photo of each equipment among equipmentIDs that
// has one, in one query, without reading the files of its other photos.
func (s *Store) MainPhotos(equipmentIDs []int) ([]OwnedAttachment, error) {
	return s.listByOwners(EquipmentPhoto, equipmentIDs, " AND is_main = 1")
}

// listByOwners is ListByOwners' and MainPhotos' work; and narrows the rows.
func (s *Store) listByOwners(k *Kind, ownerIDs []int, and string) ([]OwnedAttachment, error) {
	list := make([]OwnedAttachment, 0)
	if len(ownerIDs) == 0 {
		return list, nil
	}
	rows, err := s.db.Query(
		`SELECT `+k.ownerColumn+`, `+k.columns()+` FROM `+k.table+
			` WHERE `+k.ownerColumn+` IN (`+placeholders(len(ownerIDs))+`)`+and+` ORDER BY `+k.order(),
		ownerArgs(ownerIDs)...,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var id int
		a, err := s.scan(rows, k, &id)
		if err != nil {
			return nil, err
		}
		list = append(list, OwnedAttachment{OwnerID: id, Attachment: a})
	}
	return list, rows.Err()
}

// placeholders returns n question marks joined by commas, for an IN clause.
func placeholders(n int) string {
	return strings.TrimSuffix(strings.Repeat("?,", n), ",")
}

// ownerArgs turns owner ids into query arguments, one per placeholder.
func ownerArgs(ownerIDs []int) []any {
	args := make([]any, len(ownerIDs))
	for i, id := range ownerIDs {
		args[i] = id
	}
	return args
}

// originalName looks up the original name of the attachment of o stored at
// relPath. Its error is sql.ErrNoRows when o has no such attachment.
func (s *Store) originalName(o Owner, relPath string) (string, error) {
	k := o.kind
	var name string
	err := s.db.QueryRow(
		`SELECT original_name FROM `+k.table+` WHERE `+k.ownerColumn+` = ? AND file_path = ?`,
		o.id, relPath,
	).Scan(&name)
	return name, err
}

// attachment builds the Attachment stored at relPath, reading its size and
// type from disk. uploadKey is the browser's random key (#363), nil for a
// kind without the column or a row that has none.
//
// Reading the type opens the file and reads 512 bytes, so List opens one file
// per row and Open one per download. That cost is accepted (issue #138): an
// owner has few attachments, and storing the type in the row would need a
// migration and a backfill of the existing rows for no visible gain.
func (s *Store) attachment(relPath, originalName string, uploadedAt time.Time, uploadKey *string) Attachment {
	abs := s.abs(relPath)
	size, missing := statFile(abs)
	return Attachment{
		Name:         filepath.Base(relPath),
		OriginalName: originalName,
		Size:         size,
		MimeType:     detectMime(abs),
		UploadedAt:   uploadedAt,
		Missing:      missing,
		UploadKey:    uploadKey,
	}
}

// statFile returns the size of the file at abs, and whether it is missing from
// disk (issue #122).
func statFile(abs string) (size int64, missing bool) {
	info, err := os.Stat(abs)
	if errors.Is(err, fs.ErrNotExist) {
		return 0, true
	}
	if err != nil {
		return 0, false
	}
	return info.Size(), false
}

// detectMime sniffs the MIME type from the file's leading bytes, falling back
// to application/octet-stream.
func detectMime(path string) string {
	f, err := os.Open(path)
	if err != nil {
		return "application/octet-stream"
	}
	defer f.Close()
	buf := make([]byte, 512)
	n, _ := f.Read(buf)
	return http.DetectContentType(buf[:n])
}

// storedFile is the file Add writes an upload to.
type storedFile interface {
	io.Writer
	Sync() error
	Close() error
}

// createFile creates the file Add writes an upload to. Tests swap it to make
// the sync or the close fail.
var createFile = func(name string) (storedFile, error) {
	f, err := os.Create(name)
	if err != nil {
		return nil, err
	}
	return f, nil
}

// randSource is where randomName draws its bytes. Tests swap it to make it
// fail.
var randSource io.Reader = rand.Reader

// randomName returns a fresh name for a stored file: 32 hex characters. It
// fails rather than fall back to a fixed name, which two uploads would share.
func randomName() (string, error) {
	b := make([]byte, 16)
	if _, err := io.ReadFull(randSource, b); err != nil {
		return "", fmt.Errorf("name the stored file: %w", err)
	}
	return hex.EncodeToString(b), nil
}
