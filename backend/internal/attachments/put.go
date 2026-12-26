package attachments

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"time"
)

// Put stores the file read from src as the one attachment of o, replacing the
// one there is (the equipment's photo, doc/file-storage.md, "Equipment
// photo"). The validations and the write are Add's (stage); then the new row
// replaces the old ones in one transaction, and the replaced files are
// deleted after it, so a row never points at a missing file, even if the
// process stops midway. o must name a kind with one attachment at most.
func (s *Store) Put(o Owner, originalName string, declaredSize int64, src io.Reader) (Attachment, error) {
	st, err := s.stage(o, originalName, declaredSize, src)
	if err != nil {
		return Attachment{}, err
	}
	uploadedAt := time.Now()
	replaced, err := s.replaceRows(o, st.relPath, st.originalName, uploadedAt)
	if err != nil {
		os.Remove(st.absPath)
		return Attachment{}, err
	}
	s.removeFiles(replaced)
	return s.attachment(st.relPath, st.originalName, uploadedAt, nil), nil
}

// PutFrom copies the attachment of source named name as the one attachment
// of o, replacing the one there is (the equipment's photo set from one of its
// task or intervention photos, doc/file-storage.md, "Equipment photo"). The
// copy keeps the source's original name and extension under a fresh stored
// name, and the source is untouched: each owns its file. It answers
// ErrNotFound when the source has no such attachment or its file is gone
// from disk. o must name a kind with one attachment at most; the caller has
// settled that the source is one o may copy from.
func (s *Store) PutFrom(source Owner, name string, o Owner) (Attachment, error) {
	relPath := source.path(name)
	originalName, err := s.originalName(source, relPath)
	if err != nil {
		return Attachment{}, ErrNotFound
	}
	src := s.abs(relPath)
	if _, err := os.Stat(src); err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return Attachment{}, ErrNotFound
		}
		return Attachment{}, err
	}

	newName, err := randomName()
	if err != nil {
		return Attachment{}, err
	}
	rel := o.path(newName + filepath.Ext(name))
	abs := s.abs(rel)
	if err := copyFile(src, abs); err != nil {
		return Attachment{}, fmt.Errorf("copy the attachment: %w", err)
	}
	uploadedAt := time.Now()
	replaced, err := s.replaceRows(o, rel, originalName, uploadedAt)
	if err != nil {
		os.Remove(abs)
		return Attachment{}, err
	}
	s.removeFiles(replaced)
	return s.attachment(rel, originalName, uploadedAt, nil), nil
}

// replaceRows swaps the rows of o for the single new row, in one transaction,
// and answers the relative paths of the rows it replaced: their files are the
// caller's to remove once the transaction is committed.
func (s *Store) replaceRows(o Owner, relPath, originalName string, uploadedAt time.Time) ([]string, error) {
	k := o.kind
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback() // no-op once committed

	rows, err := tx.Query(
		`SELECT file_path FROM `+k.table+` WHERE `+k.ownerColumn+` = ?`, o.id,
	)
	if err != nil {
		return nil, err
	}
	var replaced []string
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			rows.Close()
			return nil, err
		}
		replaced = append(replaced, p)
	}
	if err := rows.Close(); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(
		`DELETE FROM `+k.table+` WHERE `+k.ownerColumn+` = ?`, o.id,
	); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(
		`INSERT INTO `+k.table+` (`+k.ownerColumn+`, file_path, original_name, uploaded_at)
		 VALUES (?, ?, ?, ?)`,
		o.id, relPath, originalName, uploadedAt,
	); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return replaced, nil
}

// removeFiles removes the files at the given relative paths, and the copies
// of the photos among them, logging a failure rather than aborting: their rows
// are gone, so what is left is an orphan, which the startup cleanup recovers.
func (s *Store) removeFiles(relPaths []string) {
	for _, rel := range relPaths {
		abs := s.abs(rel)
		if err := os.Remove(abs); err != nil && !errors.Is(err, fs.ErrNotExist) {
			log.Printf("remove replaced file %s: %v", abs, err)
		}
		s.removeCopies(rel)
	}
}
