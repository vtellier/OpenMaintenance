package attachments

import (
	"bytes"
	"errors"
	"os"
	"testing"
)

// Issue #317 review, #365: AddMain and SetMainFrom set the main photo of an
// equipment (doc/file-storage.md, "Equipment photos"). These tests pin their
// failure paths — a refused or failed one stores nothing and leaves the main
// photo as it was — and that neither deletes the previous one.

// newEquipmentPhotoStore returns the test store with the equipment photos
// table, which newTestStore does not create.
func newEquipmentPhotoStore(t *testing.T) *Store {
	t.Helper()
	s := newTestStore(t)
	createEquipmentPhotos(t, s)
	return s
}

// createEquipmentPhotos creates the equipment photos table. It mirrors its
// migrations in package db, which this package cannot import (db imports it).
func createEquipmentPhotos(t *testing.T, s *Store) {
	t.Helper()
	for _, stmt := range []string{
		`CREATE TABLE equipment_photos (
			equipment_id INTEGER NOT NULL,
			file_path TEXT PRIMARY KEY,
			original_name TEXT NOT NULL,
			uploaded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
			position INTEGER NOT NULL DEFAULT 0,
			is_main INTEGER NOT NULL DEFAULT 0,
			copied_from TEXT
		)`,
		`CREATE UNIQUE INDEX idx_equipment_photos_main ON equipment_photos(equipment_id) WHERE is_main = 1`,
	} {
		if _, err := s.db.Exec(stmt); err != nil {
			t.Fatalf("create table: %v", err)
		}
	}
}

// refusePhotoInserts makes every INSERT into equipment_photos fail, so
// adding the row fails after the new file is written.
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
func TestAddMain_RefusedUploadStoresNothing(t *testing.T) {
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
			if _, err := s.AddMain(o, tt.originalName, tt.declaredSize, bytes.NewReader(tt.body)); !errors.Is(err, tt.want) {
				t.Errorf("AddMain: err = %v, want %v", err, tt.want)
			}
			assertNothingStored(t, s, o)
		})
	}
}

// A failed write stores nothing: no row, no file.
func TestAddMain_FailedWriteStoresNothing(t *testing.T) {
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
		if _, err := s.AddMain(o, "photo.png", int64(len(photoBlob)), bytes.NewReader(photoBlob)); !errors.Is(err, errDisk) {
			t.Errorf("AddMain: err = %v, want the disk error", err)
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
		if _, err := s.AddMain(o, "photo.png", int64(len(photoBlob)), bytes.NewReader(photoBlob)); !errors.Is(err, errRand) {
			t.Errorf("AddMain: err = %v, want the random source's error", err)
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
		if _, err := s.AddMain(o, "photo.png", int64(len(photoBlob)), bytes.NewReader(photoBlob)); err == nil {
			t.Error("AddMain: err = nil, want a failure")
		}
		// The directory cannot even be read: only the rows can be checked.
		if list, err := s.List(o); err != nil || len(list) != 0 {
			t.Errorf("list = %+v, %v; want no row", list, err)
		}
	})
}

// A failed add keeps the previous photo: the new row is rolled back and the
// new file removed, the previous row and file untouched.
func TestAddMain_FailedInsertKeepsThePreviousPhoto(t *testing.T) {
	s := newEquipmentPhotoStore(t)
	o := EquipmentPhotoOwner(1)
	previous := addPhoto(t, s, o)
	refusePhotoInserts(t, s)

	if _, err := s.AddMain(o, "new.png", int64(len(photoBlob)), bytes.NewReader(photoBlob)); err == nil {
		t.Fatal("AddMain: err = nil, want the insert's failure")
	}
	assertPhotoUnchanged(t, s, o, previous, photoBlob)
}

// A source with no such attachment, or whose file is gone from disk, is not
// found, and the target stores nothing.
func TestSetMainFrom_MissingSourceIsNotFound(t *testing.T) {
	t.Run("no row for this name", func(t *testing.T) {
		s := newEquipmentPhotoStore(t)
		source := TaskPhotos(1, 7)
		target := EquipmentPhotoOwner(1)
		if _, err := s.SetMainFrom(source, "0123456789abcdef0123456789abcdef.png", target); !errors.Is(err, ErrNotFound) {
			t.Errorf("SetMainFrom: err = %v, want ErrNotFound", err)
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
		if _, err := s.SetMainFrom(source, uploaded.Name, target); !errors.Is(err, ErrNotFound) {
			t.Errorf("SetMainFrom: err = %v, want ErrNotFound", err)
		}
		assertNothingStored(t, s, target)
	})
}

// A SetMainFrom that cannot name or copy the file stores nothing.
func TestSetMainFrom_FailedCopyStoresNothing(t *testing.T) {
	t.Run("no randomness", func(t *testing.T) {
		s := newEquipmentPhotoStore(t)
		source := TaskPhotos(1, 7)
		target := EquipmentPhotoOwner(1)
		uploaded := addPhoto(t, s, source)
		errRand := errors.New("entropy unavailable")
		orig := randSource
		randSource = failingReader{errRand}
		t.Cleanup(func() { randSource = orig })

		if _, err := s.SetMainFrom(source, uploaded.Name, target); !errors.Is(err, errRand) {
			t.Errorf("SetMainFrom: err = %v, want the random source's error", err)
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

		if _, err := s.SetMainFrom(source, uploaded.Name, target); err == nil {
			t.Error("SetMainFrom: err = nil, want a failure")
		}
		// The target's directory cannot even be read: only its rows can be
		// checked.
		if list, err := s.List(target); err != nil || len(list) != 0 {
			t.Errorf("list target = %+v, %v; want no row", list, err)
		}
		assertPhotoUnchanged(t, s, source, uploaded, photoBlob)
	})
}

// A failed add keeps the previous photo of the target and leaves the source
// untouched: the copied file is removed with the rolled-back row.
func TestSetMainFrom_FailedInsertKeepsThePreviousPhoto(t *testing.T) {
	s := newEquipmentPhotoStore(t)
	source := TaskPhotos(1, 7)
	target := EquipmentPhotoOwner(1)
	uploaded := addPhoto(t, s, source)
	previous := addPhoto(t, s, target)
	refusePhotoInserts(t, s)

	if _, err := s.SetMainFrom(source, uploaded.Name, target); err == nil {
		t.Fatal("SetMainFrom: err = nil, want the insert's failure")
	}
	assertPhotoUnchanged(t, s, target, previous, photoBlob)
	assertPhotoUnchanged(t, s, source, uploaded, photoBlob)
}

// When the photo cannot be made the main one, the row added with it is rolled
// back and the previous one is still the main one.
func TestAddMain_FailedMarkRollsTheRowBack(t *testing.T) {
	s := newEquipmentPhotoStore(t)
	o := EquipmentPhotoOwner(1)
	previous := addPhoto(t, s, o)
	if _, err := s.db.Exec(`CREATE TRIGGER refuse_mark BEFORE UPDATE ON equipment_photos WHEN NEW.is_main = 1
		BEGIN SELECT RAISE(FAIL, 'refused'); END`); err != nil {
		t.Fatalf("create trigger: %v", err)
	}

	if _, err := s.AddMain(o, "new.png", int64(len(photoBlob)), bytes.NewReader(photoBlob)); err == nil {
		t.Fatal("AddMain: err = nil, want the update's failure")
	}
	assertPhotoUnchanged(t, s, o, previous, photoBlob)
	assertMain(t, s, o, previous.Name)
}

// assertMain fails unless the main photo of o is the one named name, alone.
func assertMain(t *testing.T, s *Store, o Owner, name string) {
	t.Helper()
	list, err := s.List(o)
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	var mains []string
	for _, a := range list {
		if a.Main {
			mains = append(mains, a.Name)
		}
	}
	if len(mains) != 1 || mains[0] != name {
		t.Errorf("main = %v, want %s alone", mains, name)
	}
}

// The same photo chosen again while its first copy is being written is not
// copied twice: the copy stored meanwhile becomes the main one.
func TestSetMainFrom_TheSamePhotoAtOnceIsCopiedOnce(t *testing.T) {
	s := newEquipmentPhotoStore(t)
	source := TaskPhotos(1, 7)
	target := EquipmentPhotoOwner(1)
	uploaded := addPhoto(t, s, source)

	// The other request runs when this one names its file: after it has found
	// no copy, before it has stored one.
	var other Attachment
	var otherErr error
	orig := randSource
	randSource = readerFunc(func(p []byte) (int, error) {
		randSource = orig
		other, otherErr = s.SetMainFrom(source, uploaded.Name, target)
		return orig.Read(p)
	})
	t.Cleanup(func() { randSource = orig })

	a, err := s.SetMainFrom(source, uploaded.Name, target)
	if err != nil || otherErr != nil {
		t.Fatalf("SetMainFrom: %v, the other one: %v", err, otherErr)
	}
	if a.Name != other.Name || !a.Main {
		t.Errorf("answer = %+v, want the copy %s, as main", a, other.Name)
	}
	list, err := s.List(target)
	if err != nil || len(list) != 1 {
		t.Errorf("list target = %+v, %v; want one copy", list, err)
	}
	assertMain(t, s, target, other.Name)
	if entries, err := os.ReadDir(s.abs(target.dir())); err != nil || len(entries) != 1 {
		t.Errorf("%d files (%v), want the copy alone", len(entries), err)
	}
}

// readerFunc is a function as an io.Reader.
type readerFunc func([]byte) (int, error)

func (f readerFunc) Read(p []byte) (int, error) { return f(p) }

// A photo from another owner is copied at the end and becomes the main one;
// the previous one and the source are kept.
func TestSetMainFrom_CopiesAndKeepsThePreviousPhoto(t *testing.T) {
	s := newEquipmentPhotoStore(t)
	source := TaskPhotos(1, 7)
	target := EquipmentPhotoOwner(1)
	uploaded := addPhoto(t, s, source)
	previous := addPhoto(t, s, target)

	a, err := s.SetMainFrom(source, uploaded.Name, target)
	if err != nil {
		t.Fatalf("SetMainFrom: %v", err)
	}
	if a.Name == uploaded.Name {
		t.Errorf("the copy kept the source's stored name %q", a.Name)
	}
	if a.OriginalName != uploaded.OriginalName {
		t.Errorf("original name = %q, want the source's %q", a.OriginalName, uploaded.OriginalName)
	}
	list, err := s.List(target)
	if err != nil || len(list) != 2 || list[0].Name != previous.Name || list[1].Name != a.Name {
		t.Errorf("list target = %+v, %v; want the previous one, then the copy", list, err)
	}
	assertMain(t, s, target, a.Name)
	assertPhotoUnchanged(t, s, source, uploaded, photoBlob)
}

// An upload is added at the end and becomes the main one; the previous one is
// kept.
func TestAddMain_KeepsThePreviousPhoto(t *testing.T) {
	s := newEquipmentPhotoStore(t)
	o := EquipmentPhotoOwner(1)
	previous := addPhoto(t, s, o)

	a, err := s.AddMain(o, "new.png", int64(len(photoBlob)), bytes.NewReader(photoBlob))
	if err != nil {
		t.Fatalf("AddMain: %v", err)
	}
	list, err := s.List(o)
	if err != nil || len(list) != 2 || list[0].Name != previous.Name || list[1].Name != a.Name {
		t.Errorf("list = %+v, %v; want the previous one, then the new one", list, err)
	}
	assertMain(t, s, o, a.Name)
	for _, name := range []string{previous.Name, a.Name} {
		if got, err := os.ReadFile(s.abs(o.path(name))); err != nil || !bytes.Equal(got, photoBlob) {
			t.Errorf("file %s = %d bytes, %v; want the %d uploaded", name, len(got), err, len(photoBlob))
		}
	}
}

// Deleting a photo and choosing which one takes over is one transaction: when
// the other one cannot be marked, nothing is deleted.
func TestDelete_MainPhotoFailedPromotionDeletesNothing(t *testing.T) {
	s := newEquipmentPhotoStore(t)
	o := EquipmentPhotoOwner(1)
	main := addPhoto(t, s, o)
	next := addPhoto(t, s, o)
	if _, err := s.db.Exec(`CREATE TRIGGER refuse_mark BEFORE UPDATE ON equipment_photos WHEN NEW.is_main = 1
		BEGIN SELECT RAISE(FAIL, 'refused'); END`); err != nil {
		t.Fatalf("create trigger: %v", err)
	}

	if err := s.Delete(o, main.Name); err == nil {
		t.Fatal("Delete: err = nil, want the update's failure")
	}

	list, err := s.List(o)
	if err != nil || len(list) != 2 || list[0].Name != main.Name || list[1].Name != next.Name {
		t.Errorf("list = %+v, %v; want both photos", list, err)
	}
	assertMain(t, s, o, main.Name)
	for _, name := range []string{main.Name, next.Name} {
		if _, err := os.Stat(s.abs(o.path(name))); err != nil {
			t.Errorf("file %s: %v, want it kept", name, err)
		}
	}
}
