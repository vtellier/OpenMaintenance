package attachments

import (
	"bytes"
	"errors"
	"reflect"
	"strings"
	"testing"
)

// pngBytes is the start of a PNG file: enough for the type sniffing.
var pngBytes = []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00")

// Issue #26: a task's photos are kept under the task's equipment, like the
// photos of an intervention, and served inline.
func TestTaskPhotos_RoundTripUnderTheEquipment(t *testing.T) {
	s := newTestStore(t)
	o := TaskPhotos(3, 7)

	a, err := s.Add(o, "hull.png", int64(len(pngBytes)), bytes.NewReader(pngBytes), nil)
	if err != nil {
		t.Fatalf("Add: %v", err)
	}
	if !strings.HasSuffix(a.Name, ".png") {
		t.Errorf("stored name = %q, want a .png name", a.Name)
	}
	rel := "files/equipments/3/tasks/7/" + a.Name
	if got := readFile(t, s, rel); got != string(pngBytes) {
		t.Errorf("stored file %s holds %q", rel, got)
	}

	list, err := s.List(o)
	if err != nil || len(list) != 1 || list[0].OriginalName != "hull.png" || list[0].MimeType != "image/png" || list[0].Missing {
		t.Fatalf("List = %+v (%v), want the one png", list, err)
	}
	if n, err := s.Count(TaskPhoto, 7); err != nil || n != 1 {
		t.Errorf("Count = %d (%v), want 1", n, err)
	}

	d, err := s.Open(o, a.Name)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	if d.Disposition != "inline" || d.MimeType != "image/png" {
		t.Errorf("served as %q %q, want inline image/png", d.Disposition, d.MimeType)
	}

	// Another task's photos are not this task's.
	if _, err := s.Open(TaskPhotos(3, 8), a.Name); !errors.Is(err, ErrNotFound) {
		t.Errorf("Open under another task = %v, want ErrNotFound", err)
	}
	if err := s.Delete(TaskPhotos(3, 8), a.Name); !errors.Is(err, ErrNotFound) {
		t.Errorf("Delete under another task = %v, want ErrNotFound", err)
	}
	if err := s.Delete(o, a.Name); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	assertNothingStored(t, s, o)
}

// Issue #26: the same types and cap as an intervention's photos.
func TestTaskPhotos_RefusesANonImageAndAnOversizedFile(t *testing.T) {
	s := newTestStore(t)
	o := TaskPhotos(3, 7)

	if _, err := s.Add(o, "notes.txt", 5, strings.NewReader("hello"), nil); !errors.Is(err, ErrNotAllowed) {
		t.Errorf("a text file: err = %v, want ErrNotAllowed", err)
	}
	if _, err := s.Add(o, "big.png", maxPhotoSize+1, bytes.NewReader(pngBytes), nil); !errors.Is(err, ErrTooLarge) {
		t.Errorf("an oversized file: err = %v, want ErrTooLarge", err)
	}
	assertNothingStored(t, s, o)
}

// Issue #26: a task photo is a registered kind, so the orphan cleanup never
// moves one while its row exists, and the missing-file check counts it.
func TestCleanOrphans_LeavesATaskPhotoItsRowReferences(t *testing.T) {
	s := newTestStore(t)
	o := TaskPhotos(3, 7)
	a, err := s.Add(o, "hull.png", int64(len(pngBytes)), bytes.NewReader(pngBytes), nil)
	if err != nil {
		t.Fatalf("Add: %v", err)
	}
	kept := "files/equipments/3/tasks/7/" + a.Name
	stray := "files/equipments/3/tasks/7/stray.png"
	writeFile(t, s, stray, "no row")

	got, err := s.CleanOrphans()
	if err != nil {
		t.Fatalf("CleanOrphans: %v", err)
	}

	if c := readFile(t, s, kept); c != string(pngBytes) {
		t.Errorf("the referenced task photo changed: %q", c)
	}
	assertAbsent(t, s, "files/.orphans/"+strings.TrimPrefix(kept, "files/"))
	if want := []string{stray}; !reflect.DeepEqual(got.Moved, want) {
		t.Errorf("Moved = %v, want only the unreferenced %v", got.Moved, want)
	}
}

func TestCheckFiles_CountsTaskPhotos(t *testing.T) {
	s := newTestStore(t)
	a, err := s.Add(TaskPhotos(3, 7), "hull.png", int64(len(pngBytes)), bytes.NewReader(pngBytes), nil)
	if err != nil {
		t.Fatalf("Add: %v", err)
	}
	writeFile(t, s, "files/equipments/3/tasks/7/other.png", "x")
	if _, err := s.db.Exec(`INSERT INTO task_files (task_id, file_path, original_name) VALUES (7, 'files/equipments/3/tasks/7/gone.png', 'gone.png')`); err != nil {
		t.Fatal(err)
	}

	check, err := s.CheckFiles()
	if err != nil {
		t.Fatalf("CheckFiles: %v", err)
	}

	if check.Referenced != 2 {
		t.Errorf("Referenced = %d, want 2", check.Referenced)
	}
	if want := []string{"files/equipments/3/tasks/7/gone.png"}; !reflect.DeepEqual(check.Missing, want) {
		t.Errorf("Missing = %v, want %v (the stored %s is there)", check.Missing, want, a.Name)
	}
}
