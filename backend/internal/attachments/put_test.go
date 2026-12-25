package attachments

import (
	"bytes"
	"errors"
	"os"
	"testing"
)

// Issue #317 review: Put and PutFrom set the one attachment of an owner (the
// equipment's photo, doc/file-storage.md, "Equipment photo"), replacing the
// one there is. These tests pin their failure paths: a refused or failed put
// stores nothing, and a failed replace leaves the previous photo in place.

// newEquipmentPhotoStore returns the test store with the equipment photos
// table, which newTestStore does not create. The table mirrors its migration
// in package db, which this package cannot import (db imports it).
func newEquipmentPhotoStore(t *testing.T) *Store {
	t.Helper()
	s := newTestStore(t)
	if _, err := s.db.Exec(`CREATE TABLE equipment_photos (
		equipment_id INTEGER NOT NULL UNIQUE,
		file_path TEXT PRIMARY KEY,
		original_name TEXT NOT NULL,
		uploaded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
	)`); err != nil {
		t.Fatalf("create table: %v", err)
	}
	return s
}

// refusePhotoInserts makes every INSERT into equipment_photos fail, so
// replaceRows fails after the new file is written.
func refusePhotoInserts(t *testing.T, s *Store) {
	t.Helper()
	if _, err := s.db.Exec(`CREATE TRIGGER refuse_photo_insert BEFORE INSERT ON equipment_photos
		BEGIN SELECT RAISE(FAIL, 'refused'); END`); err != nil {
		t.Fatalf("create trigger: %v", err)
	}
}

// assertPhotoUnchanged fails unless o still has exactly the photo a, its file
// byte for byte, and nothing else on disk.
func assertPhotoUnchanged(t *testing.T, s *Store, o Owner, a Attachment, content []byte) {
	t.Helper()
	list, err := s.List(o)
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if len(list) != 1 || list[0].Name != a.Name || list[0].Missing {
		t.Errorf("list = %+v, want the previous photo %s alone", list, a.Name)
	}
	got, err := os.ReadFile(s.abs(o.path(a.Name)))
	if err != nil {
		t.Fatalf("read the previous photo: %v", err)
	}
	if !bytes.Equal(got, content) {
		t.Errorf("the previous photo changed (%d bytes, want %d)", len(got), len(content))
	}
	entries, err := os.ReadDir(s.abs(o.dir()))
	if err != nil {
		t.Fatalf("read dir: %v", err)
	}
	if len(entries) != 1 {
		t.Errorf("%d files in the directory, want the previous photo alone", len(entries))
	}
}

// A refused upload stores nothing: no row, no file.
func TestPut_RefusedUploadStoresNothing(t *testing.T) {
	overCapBody := append(append([]byte{}, photoBlob...), make([]byte, maxPhotoSize)...)
	tests := []struct {
		name         string
		originalName string
		declaredSize int64
		body         []byte
		want         error
	}{
		{"over the cap", "big.png", maxPhotoSize + 1, photoBlob, ErrTooLarge},
		{"a type not allowed", "notes.txt", 5, []byte("hello"), ErrNotAllowed},
		// A small declaration over a body over the cap: the cap is enforced
		// again while reading.
		{"a body over the cap behind a small declaration", "photo.png", int64(len(photoBlob)), overCapBody, ErrTooLarge},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := newEquipmentPhotoStore(t)
			o := EquipmentPhotoOwner(1)
			if _, err := s.Put(o, tt.originalName, tt.declaredSize, bytes.NewReader(tt.body)); !errors.Is(err, tt.want) {
				t.Errorf("Put: err = %v, want %v", err, tt.want)
			}
			assertNothingStored(t, s, o)
		})
	}
}

// A failed write stores nothing: no row, no file.
func TestPut_FailedWriteStoresNothing(t *testing.T) {
	t.Run("the sync fails", func(t *testing.T) {
		s := newEquipmentPhotoStore(t)
		errDisk := errors.New("no space left on device")
		orig := createFile
		createFile = func(name string) (storedFile, error) {
			f, err := os.Create(name)
			if err != nil {
				return nil, err
			}
			return failingFile{File: f, syncErr: errDisk}, nil
		}
		t.Cleanup(func() { createFile = orig })

		o := EquipmentPhotoOwner(1)
		if _, err := s.Put(o, "photo.png", int64(len(photoBlob)), bytes.NewReader(photoBlob)); !errors.Is(err, errDisk) {
			t.Errorf("Put: err = %v, want the disk error", err)
		}
		assertNothingStored(t, s, o)
	})

	t.Run("no randomness", func(t *testing.T) {
		s := newEquipmentPhotoStore(t)
		errRand := errors.New("entropy unavailable")
		orig := randSource
		randSource = failingReader{errRand}
		t.Cleanup(func() { randSource = orig })

		o := EquipmentPhotoOwner(1)
		if _, err := s.Put(o, "photo.png", int64(len(photoBlob)), bytes.NewReader(photoBlob)); !errors.Is(err, errRand) {
			t.Errorf("Put: err = %v, want the random source's error", err)
		}
		assertNothingStored(t, s, o)
	})

	t.Run("the directory cannot be created", func(t *testing.T) {
		s := newEquipmentPhotoStore(t)
		// A regular file where the equipment's directory should be.
		if err := os.MkdirAll(s.abs("files"), 0755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
		if err := os.WriteFile(s.abs("files/equipments"), []byte("blocking file"), 0644); err != nil {
			t.Fatalf("write the blocking file: %v", err)
		}

		o := EquipmentPhotoOwner(1)
		if _, err := s.Put(o, "photo.png", int64(len(photoBlob)), bytes.NewReader(photoBlob)); err == nil {
			t.Error("Put: err = nil, want a failure")
		}
		// The directory cannot even be read: only the rows can be checked.
		if list, err := s.List(o); err != nil || len(list) != 0 {
			t.Errorf("list = %+v, %v; want no row", list, err)
		}
	})
}

// A failed replace keeps the previous photo: the new row is rolled back and
// the new file removed, the previous row and file untouched.
func TestPut_FailedReplaceKeepsThePreviousPhoto(t *testing.T) {
	s := newEquipmentPhotoStore(t)
	o := EquipmentPhotoOwner(1)
	previous := addPhoto(t, s, o)
	refusePhotoInserts(t, s)

	if _, err := s.Put(o, "new.png", int64(len(photoBlob)), bytes.NewReader(photoBlob)); err == nil {
		t.Fatal("Put: err = nil, want the insert's failure")
	}
	assertPhotoUnchanged(t, s, o, previous, photoBlob)
}

// A source with no such attachment, or whose file is gone from disk, is not
// found, and the target stores nothing.
func TestPutFrom_MissingSourceIsNotFound(t *testing.T) {
	t.Run("no row for this name", func(t *testing.T) {
		s := newEquipmentPhotoStore(t)
		source := TaskPhotos(1, 7)
		target := EquipmentPhotoOwner(1)
		if _, err := s.PutFrom(source, "0123456789abcdef0123456789abcdef.png", target); !errors.Is(err, ErrNotFound) {
			t.Errorf("PutFrom: err = %v, want ErrNotFound", err)
		}
		assertNothingStored(t, s, target)
	})

	t.Run("the file is gone from disk", func(t *testing.T) {
		s := newEquipmentPhotoStore(t)
		source := TaskPhotos(1, 7)
		target := EquipmentPhotoOwner(1)
		uploaded := addPhoto(t, s, source)
		if err := os.Remove(s.abs(source.path(uploaded.Name))); err != nil {
			t.Fatalf("remove the source file: %v", err)
		}
		if _, err := s.PutFrom(source, uploaded.Name, target); !errors.Is(err, ErrNotFound) {
			t.Errorf("PutFrom: err = %v, want ErrNotFound", err)
		}
		assertNothingStored(t, s, target)
	})
}

// A PutFrom that cannot name or copy the file stores nothing.
func TestPutFrom_FailedCopyStoresNothing(t *testing.T) {
	t.Run("no randomness", func(t *testing.T) {
		s := newEquipmentPhotoStore(t)
		source := TaskPhotos(1, 7)
		target := EquipmentPhotoOwner(1)
		uploaded := addPhoto(t, s, source)
		errRand := errors.New("entropy unavailable")
		orig := randSource
		randSource = failingReader{errRand}
		t.Cleanup(func() { randSource = orig })

		if _, err := s.PutFrom(source, uploaded.Name, target); !errors.Is(err, errRand) {
			t.Errorf("PutFrom: err = %v, want the random source's error", err)
		}
		assertNothingStored(t, s, target)
		assertPhotoUnchanged(t, s, source, uploaded, photoBlob)
	})

	t.Run("the target directory cannot be created", func(t *testing.T) {
		s := newEquipmentPhotoStore(t)
		source := TaskPhotos(2, 7)
		target := EquipmentPhotoOwner(1)
		uploaded := addPhoto(t, s, source)
		// A regular file where the target equipment's directory should be.
		if err := os.MkdirAll(s.abs("files"), 0755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
		if err := os.WriteFile(s.abs("files/equipments/1"), []byte("blocking file"), 0644); err != nil {
			t.Fatalf("write the blocking file: %v", err)
		}

		if _, err := s.PutFrom(source, uploaded.Name, target); err == nil {
			t.Error("PutFrom: err = nil, want a failure")
		}
		// The target's directory cannot even be read: only its rows can be
		// checked.
		if list, err := s.List(target); err != nil || len(list) != 0 {
			t.Errorf("list target = %+v, %v; want no row", list, err)
		}
		assertPhotoUnchanged(t, s, source, uploaded, photoBlob)
	})
}

// A failed replace keeps the previous photo of the target and leaves the
// source untouched: the copied file is removed with the rolled-back row.
func TestPutFrom_FailedReplaceKeepsThePreviousPhoto(t *testing.T) {
	s := newEquipmentPhotoStore(t)
	source := TaskPhotos(1, 7)
	target := EquipmentPhotoOwner(1)
	uploaded := addPhoto(t, s, source)
	previous := addPhoto(t, s, target)
	refusePhotoInserts(t, s)

	if _, err := s.PutFrom(source, uploaded.Name, target); err == nil {
		t.Fatal("PutFrom: err = nil, want the insert's failure")
	}
	assertPhotoUnchanged(t, s, target, previous, photoBlob)
	assertPhotoUnchanged(t, s, source, uploaded, photoBlob)
}

// A PutFrom that succeeds replaces the previous photo and leaves the source
// untouched (doc/file-storage.md, "Equipment photo").
func TestPutFrom_ReplacesThePreviousPhoto(t *testing.T) {
	s := newEquipmentPhotoStore(t)
	source := TaskPhotos(1, 7)
	target := EquipmentPhotoOwner(1)
	uploaded := addPhoto(t, s, source)
	previous := addPhoto(t, s, target)

	a, err := s.PutFrom(source, uploaded.Name, target)
	if err != nil {
		t.Fatalf("PutFrom: %v", err)
	}
	if a.Name == uploaded.Name {
		t.Errorf("the copy kept the source's stored name %q", a.Name)
	}
	if a.OriginalName != uploaded.OriginalName {
		t.Errorf("original name = %q, want the source's %q", a.OriginalName, uploaded.OriginalName)
	}
	list, err := s.List(target)
	if err != nil || len(list) != 1 || list[0].Name != a.Name {
		t.Errorf("list target = %+v, %v; want the copy alone", list, err)
	}
	if _, err := os.Stat(s.abs(target.path(previous.Name))); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the replaced photo's file is still on disk")
	}
	assertPhotoUnchanged(t, s, source, uploaded, photoBlob)
}

// A Put that succeeds replaces the previous photo (doc/file-storage.md,
// "Equipment photo").
func TestPut_ReplacesThePreviousPhoto(t *testing.T) {
	s := newEquipmentPhotoStore(t)
	o := EquipmentPhotoOwner(1)
	previous := addPhoto(t, s, o)

	a, err := s.Put(o, "new.png", int64(len(photoBlob)), bytes.NewReader(photoBlob))
	if err != nil {
		t.Fatalf("Put: %v", err)
	}
	if a.Name == previous.Name {
		t.Errorf("the new photo kept the previous stored name %q", a.Name)
	}
	list, err := s.List(o)
	if err != nil || len(list) != 1 || list[0].Name != a.Name {
		t.Errorf("list = %+v, %v; want the new photo alone", list, err)
	}
	if _, err := os.Stat(s.abs(o.path(previous.Name))); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the replaced photo's file is still on disk")
	}
	if got, err := os.ReadFile(s.abs(o.path(a.Name))); err != nil || !bytes.Equal(got, photoBlob) {
		t.Errorf("the new photo's file = %d bytes, %v; want the uploaded %d", len(got), err, len(photoBlob))
	}
}
