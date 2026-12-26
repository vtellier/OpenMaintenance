package attachments

import (
	"bytes"
	"errors"
	"os"
	"testing"
)

// Issue #316, "One photo on several interventions" (doc/file-storage.md): the
// store copies one attachment to other owners, all or nothing.

// newPhotoStore returns the test store with the intervention photos table,
// which newTestStore does not create.
func newPhotoStore(t *testing.T) *Store {
	t.Helper()
	s := newTestStore(t)
	if _, err := s.db.Exec(`CREATE TABLE intervention_files (
		intervention_id INTEGER NOT NULL,
		file_path TEXT PRIMARY KEY,
		original_name TEXT NOT NULL,
		uploaded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
		upload_key TEXT
	)`); err != nil {
		t.Fatalf("create table: %v", err)
	}
	return s
}

// photoBlob is a minimal blob whose leading bytes sniff as image/png.
var photoBlob = append([]byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}, []byte("fake png body")...)

// addPhoto stores a photo of o and returns it.
func addPhoto(t *testing.T, s *Store, o Owner) Attachment {
	t.Helper()
	a, err := s.Add(o, "before.png", int64(len(photoBlob)), bytes.NewReader(photoBlob), nil)
	if err != nil {
		t.Fatalf("add the source photo: %v", err)
	}
	return a
}

// fixedReader is a random source that always reads the same bytes.
type fixedReader struct{}

func (fixedReader) Read(p []byte) (int, error) {
	for i := range p {
		p[i] = 0xAB
	}
	return len(p), nil
}

func TestCopy_CopiesTheFileToEachTarget(t *testing.T) {
	s := newPhotoStore(t)
	source := InterventionPhotos(1, 11)
	uploaded := addPhoto(t, s, source)
	targets := []Owner{InterventionPhotos(1, 12), InterventionPhotos(2, 13)}

	copies, err := s.Copy(source, uploaded.Name, targets)
	if err != nil {
		t.Fatalf("copy: %v", err)
	}
	if len(copies) != len(targets) {
		t.Fatalf("copied %d files, want %d", len(copies), len(targets))
	}
	for i, target := range targets {
		c := copies[i]
		if c.Name == uploaded.Name {
			t.Errorf("copy %d kept the source's stored name %q", i, c.Name)
		}
		if c.OriginalName != "before.png" {
			t.Errorf("copy %d original_name = %q, want before.png", i, c.OriginalName)
		}
		if c.Size != int64(len(photoBlob)) || c.Missing {
			t.Errorf("copy %d = %+v, want the photo's size, present", i, c)
		}
		if c.UploadedAt.IsZero() {
			t.Errorf("copy %d has no uploaded_at", i)
		}
		// The bytes are the source's, under the target's own directory.
		abs := s.abs(target.path(c.Name))
		got, err := os.ReadFile(abs)
		if err != nil {
			t.Errorf("read copy %d: %v", i, err)
		} else if !bytes.Equal(got, photoBlob) {
			t.Errorf("copy %d holds different bytes", i)
		}
		list, err := s.List(target)
		if err != nil || len(list) != 1 || list[0].Name != c.Name {
			t.Errorf("list target %d = %+v, %v; want the copy alone", i, list, err)
		}
	}
	if copies[0].Name == copies[1].Name {
		t.Errorf("both copies share the stored name %q", copies[0].Name)
	}
	// The source is untouched.
	if list, err := s.List(source); err != nil || len(list) != 1 || list[0].Name != uploaded.Name {
		t.Errorf("list source = %+v, %v; want the original alone", list, err)
	}
}

func TestCopy_MissingSourceIsNotFound(t *testing.T) {
	s := newPhotoStore(t)
	source := InterventionPhotos(1, 11)
	uploaded := addPhoto(t, s, source)
	target := InterventionPhotos(1, 12)

	// No row for this name.
	if _, err := s.Copy(source, "0123456789abcdef0123456789abcdef.png", []Owner{target}); !errors.Is(err, ErrNotFound) {
		t.Errorf("copy an unknown name: got %v, want ErrNotFound", err)
	}
	// The row exists but the file is gone from disk.
	if err := os.Remove(s.abs(source.path(uploaded.Name))); err != nil {
		t.Fatalf("remove the source file: %v", err)
	}
	if _, err := s.Copy(source, uploaded.Name, []Owner{target}); !errors.Is(err, ErrNotFound) {
		t.Errorf("copy a file gone from disk: got %v, want ErrNotFound", err)
	}
	assertNothingStored(t, s, target)
}

// A copy that fails keeps none of the copies, rows and bytes alike.
func TestCopy_OneFailedCopyKeepsNone(t *testing.T) {
	s := newPhotoStore(t)
	source := InterventionPhotos(1, 11)
	uploaded := addPhoto(t, s, source)
	ok := InterventionPhotos(1, 12)
	blocked := InterventionPhotos(2, 13)

	// A regular file where the blocked target's directory should be makes
	// its copy fail.
	if err := os.MkdirAll(s.abs("files/equipments"), 0755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(s.abs("files/equipments/2"), []byte("blocking file"), 0644); err != nil {
		t.Fatalf("write the blocking file: %v", err)
	}

	if _, err := s.Copy(source, uploaded.Name, []Owner{ok, blocked}); err == nil {
		t.Fatal("copy to a blocked directory: got no error, want one")
	}
	assertNothingStored(t, s, ok)
	// The blocked target's directory cannot even be read (a file blocks the
	// path): only its rows can be checked.
	if list, err := s.List(blocked); err != nil || len(list) != 0 {
		t.Errorf("list blocked target = %+v, %v; want no row", list, err)
	}
	// The source is untouched.
	if list, err := s.List(source); err != nil || len(list) != 1 {
		t.Errorf("list source = %+v, %v; want the original alone", list, err)
	}
}

// A failed insert keeps none of the copies either: the rows of one
// transaction, the bytes removed with them.
func TestCopy_FailedInsertKeepsNone(t *testing.T) {
	s := newPhotoStore(t)
	source := InterventionPhotos(1, 11)
	uploaded := addPhoto(t, s, source)
	target := InterventionPhotos(1, 12)

	// The same random bytes for every name: two targets of one owner get the
	// same stored path, and the second insert breaks the primary key.
	orig := randSource
	randSource = fixedReader{}
	t.Cleanup(func() { randSource = orig })

	if _, err := s.Copy(source, uploaded.Name, []Owner{target, target}); err == nil {
		t.Fatal("copy twice to one owner with one name: got no error, want one")
	}
	assertNothingStored(t, s, target)
	if list, err := s.List(source); err != nil || len(list) != 1 {
		t.Errorf("list source = %+v, %v; want the original alone", list, err)
	}
}

func TestCopy_NoRandomnessStoresNothing(t *testing.T) {
	s := newPhotoStore(t)
	source := InterventionPhotos(1, 11)
	uploaded := addPhoto(t, s, source)
	target := InterventionPhotos(1, 12)

	errRand := errors.New("entropy unavailable")
	orig := randSource
	randSource = failingReader{errRand}
	t.Cleanup(func() { randSource = orig })

	if _, err := s.Copy(source, uploaded.Name, []Owner{target}); !errors.Is(err, errRand) {
		t.Errorf("got %v, want the random source's error", err)
	}
	assertNothingStored(t, s, target)
}
