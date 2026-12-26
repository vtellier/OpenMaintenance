package attachments

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"time"
)

// Copy copies the attachment of source stored under name to each of targets,
// and answers the created attachments, in the targets' order (doc/
// file-storage.md, "One photo on several interventions"). Every copy gets a
// fresh stored name with the source's extension and keeps its original name;
// each target owns its file, so deleting one changes nothing for the others.
// The targets must be of the source's kind; the caller has settled that they
// exist and are in the source's space.
//
// Files and rows cannot change in one transaction, so the steps are ordered
// like Move's, to never leave a row pointing at a missing file, even after a
// crash:
//  1. copy the bytes to each target, flushed to disk;
//  2. in one transaction, insert all the rows;
//  3. answer the copies.
//
// If step 1 or 2 fails, the copies are removed and no row is kept: all or
// nothing. A crash can only leave unreferenced files behind, never a dangling
// row. ErrNotFound is answered when the source has no such attachment or its
// file is gone from disk.
func (s *Store) Copy(source Owner, name string, targets []Owner) ([]Attachment, error) {
	k := source.kind
	relPath := source.path(name)
	originalName, err := s.originalName(source, relPath)
	if err != nil {
		return nil, ErrNotFound
	}
	// The upload key of the source (#363), carried by every copy; nil for a
	// kind without the column.
	var uploadKey *string
	if k.uploadKeyColumn != "" {
		if err := s.db.QueryRow(
			`SELECT `+k.uploadKeyColumn+` FROM `+k.table+` WHERE `+k.ownerColumn+` = ? AND file_path = ?`,
			source.id, relPath,
		).Scan(&uploadKey); err != nil {
			return nil, err
		}
	}
	src := s.abs(relPath)
	if _, err := os.Stat(src); err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	// 1. Copy the bytes.
	ext := filepath.Ext(name)
	uploadedAt := time.Now()
	rels := make([]string, 0, len(targets))
	copies := make([]string, 0, len(targets))
	dirs := make([]string, 0, len(targets))
	removeCopies := func() {
		for _, c := range copies {
			os.Remove(c)
		}
		for _, d := range dirs {
			os.Remove(s.abs(d)) // only succeeds if left empty
		}
	}
	for _, target := range targets {
		newName, err := randomName()
		if err != nil {
			removeCopies()
			return nil, err
		}
		rel := target.path(newName + ext)
		abs := s.abs(rel)
		if err := copyFile(src, abs); err != nil {
			removeCopies()
			return nil, fmt.Errorf("copy the attachment: %w", err)
		}
		rels = append(rels, rel)
		copies = append(copies, abs)
		dirs = append(dirs, target.dir())
	}

	// 2. One transaction for all the rows.
	tx, err := s.db.Begin()
	if err != nil {
		removeCopies()
		return nil, err
	}
	defer tx.Rollback() // no-op once committed
	for i, target := range targets {
		if k.uploadKeyColumn != "" {
			if _, err := tx.Exec(
				`INSERT INTO `+k.table+` (`+k.ownerColumn+`, file_path, original_name, uploaded_at, `+k.uploadKeyColumn+`)
				 VALUES (?, ?, ?, ?, ?)`,
				target.id, rels[i], originalName, uploadedAt, uploadKey,
			); err != nil {
				removeCopies()
				return nil, err
			}
		} else {
			if _, err := tx.Exec(
				`INSERT INTO `+k.table+` (`+k.ownerColumn+`, file_path, original_name, uploaded_at)
				 VALUES (?, ?, ?, ?)`,
				target.id, rels[i], originalName, uploadedAt,
			); err != nil {
				removeCopies()
				return nil, err
			}
		}
	}
	if err := tx.Commit(); err != nil {
		removeCopies()
		return nil, err
	}

	// 3. Answer the copies, in the targets' order.
	out := make([]Attachment, 0, len(targets))
	for i := range targets {
		out = append(out, s.attachment(rels[i], originalName, uploadedAt, uploadKey))
	}
	return out, nil
}
