package attachments

import (
	"database/sql"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"time"
)

// Setting the main photo of an equipment (doc/file-storage.md, "Equipment
// photos"; #365). Nothing is replaced or deleted: the previous main photo
// stays among the photos. The functions here take an owner of an ordered kind.

// AddMain stores the file read from src as a new attachment of o, at the end,
// and makes it the main one. The validations and the write are Add's (stage);
// the row is added and made the main one in one transaction. A refused or
// failed upload leaves no file and no row, and the main one as it was.
func (s *Store) AddMain(o Owner, originalName string, declaredSize int64, src io.Reader) (Attachment, error) {
	st, err := s.stage(o, originalName, declaredSize, src)
	if err != nil {
		return Attachment{}, err
	}
	a, err := s.insertMain(o, st.relPath, st.originalName, nil)
	if err != nil {
		os.Remove(st.absPath)
	}
	return a, err
}

// SetMainFrom makes the attachment of source named name the main one of o. One
// of o's own (source is o) is only marked. So is the copy o already has of
// another owner's: nothing is copied twice. Without one, it is copied first,
// the copy added at the end, remembering the source's path, keeping its
// original name and extension under a fresh stored name: each owns its file,
// and the source is untouched. It answers ErrNotFound, changing nothing, when
// the source has no such attachment or the file to copy or mark is gone from
// disk. The caller has settled that the source is one o may copy from.
func (s *Store) SetMainFrom(source Owner, name string, o Owner) (Attachment, error) {
	relPath := source.path(name)
	var originalName string
	var uploadedAt time.Time
	k := source.kind
	if err := s.db.QueryRow(
		`SELECT original_name, uploaded_at FROM `+k.table+` WHERE `+k.ownerColumn+` = ? AND file_path = ?`,
		source.id, relPath,
	).Scan(&originalName, &uploadedAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return Attachment{}, ErrNotFound
		}
		return Attachment{}, err
	}
	if source != o {
		var copyPath, copyName string
		var copiedAt time.Time
		err := findCopy(s.db, o, relPath).Scan(&copyPath, &copyName, &copiedAt)
		if err == nil {
			return s.mark(o, copyPath, copyName, copiedAt)
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return Attachment{}, err
		}
	}
	src := s.abs(relPath)
	if _, err := os.Stat(src); err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return Attachment{}, ErrNotFound
		}
		return Attachment{}, err
	}

	if source == o {
		return s.mark(o, relPath, originalName, uploadedAt)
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
	a, err := s.insertMain(o, rel, originalName, &relPath)
	if err != nil {
		os.Remove(abs)
	}
	return a, err
}

// ErrOrderOutdated reports an order that does not name every attachment of the
// owner exactly once: they changed since it was drawn up.
var ErrOrderOutdated = errors.New("the order does not name every attachment once")

// Reorder puts o's attachments in the order of names, their stored names. The
// main one stays the main one. It answers ErrOrderOutdated, storing nothing,
// when names holds anything else than each of them exactly once.
func (s *Store) Reorder(o Owner, names []string) error {
	k := o.kind
	return s.inTx(func(tx *sql.Tx) error {
		// A write first: it takes the lock before anything is counted, so none
		// is added or deleted before the order is stored.
		res, err := tx.Exec(
			`UPDATE `+k.table+` SET position = position WHERE `+k.ownerColumn+` = ?`, o.id,
		)
		if err != nil {
			return err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return err
		}
		if n != int64(len(names)) {
			return ErrOrderOutdated
		}
		named := make(map[string]bool, len(names))
		for position, name := range names {
			if named[name] {
				return ErrOrderOutdated
			}
			named[name] = true
			res, err := tx.Exec(
				`UPDATE `+k.table+` SET position = ? WHERE `+k.ownerColumn+` = ? AND file_path = ?`,
				position, o.id, o.path(name),
			)
			if err != nil {
				return err
			}
			n, err := res.RowsAffected()
			if err != nil {
				return err
			}
			if n == 0 {
				return ErrOrderOutdated
			}
		}
		return nil
	})
}

// mark makes the attachment of o stored at relPath, which o already has, the
// main one.
func (s *Store) mark(o Owner, relPath, originalName string, uploadedAt time.Time) (Attachment, error) {
	if err := s.inTx(func(tx *sql.Tx) error { return setMain(tx, o, relPath) }); err != nil {
		return Attachment{}, err
	}
	a := s.attachment(relPath, originalName, uploadedAt, nil)
	a.Main = true
	return a, nil
}

// UnsetMain stops using o's main attachment, if it has one. Every attachment
// is kept, and no other takes its place.
func (s *Store) UnsetMain(o Owner) error {
	return unsetMain(s.db, o)
}

// insertMain adds the row of the file at relPath at the end of o's and makes
// it the main one, in one transaction. copiedFrom is the path of the attachment
// it is a copy of, nil for an upload. When o has a copy of it already, stored
// while this one was being written, that copy is made the main one instead and
// the file at relPath is removed: nothing is copied twice.
func (s *Store) insertMain(o Owner, relPath, originalName string, copiedFrom *string) (Attachment, error) {
	uploadedAt := time.Now()
	stored := relPath
	if err := s.inTx(func(tx *sql.Tx) error {
		// A write first: it takes the lock, so no other copy is stored between
		// the look-up and the insert.
		if err := unsetMain(tx, o); err != nil {
			return err
		}
		if copiedFrom != nil {
			err := findCopy(tx, o, *copiedFrom).Scan(&stored, &originalName, &uploadedAt)
			if err == nil {
				return setMain(tx, o, stored)
			}
			if !errors.Is(err, sql.ErrNoRows) {
				return err
			}
		}
		if err := insertLast(tx, o, relPath, originalName, uploadedAt, copiedFrom); err != nil {
			return err
		}
		return setMain(tx, o, relPath)
	}); err != nil {
		return Attachment{}, err
	}
	if stored != relPath {
		os.Remove(s.abs(relPath))
	}
	a := s.attachment(stored, originalName, uploadedAt, nil)
	a.Main = true
	return a, nil
}

// findCopy looks up, through q, the copy o has of the attachment at copiedFrom:
// its path, original name and upload time.
func findCopy(q interface {
	QueryRow(query string, args ...any) *sql.Row
}, o Owner, copiedFrom string) *sql.Row {
	return q.QueryRow(
		`SELECT file_path, original_name, uploaded_at FROM `+o.kind.table+
			` WHERE `+o.kind.ownerColumn+` = ? AND copied_from = ?`,
		o.id, copiedFrom,
	)
}

// setMain makes, in tx, the attachment of o at relPath the only main one, and
// answers ErrNotFound when o has none there. The other is unmarked first: the
// table allows one main at most at any moment.
func setMain(tx *sql.Tx, o Owner, relPath string) error {
	if err := unsetMain(tx, o); err != nil {
		return err
	}
	res, err := tx.Exec(
		`UPDATE `+o.kind.table+` SET is_main = 1 WHERE `+o.kind.ownerColumn+` = ? AND file_path = ?`,
		o.id, relPath,
	)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// unsetMain leaves, through ex, o with no main attachment.
func unsetMain(ex Execer, o Owner) error {
	_, err := ex.Exec(
		`UPDATE `+o.kind.table+` SET is_main = 0 WHERE `+o.kind.ownerColumn+` = ? AND is_main = 1`, o.id,
	)
	return err
}

// inTx runs fn in a transaction.
func (s *Store) inTx(fn func(tx *sql.Tx) error) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback() // no-op once committed
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}
