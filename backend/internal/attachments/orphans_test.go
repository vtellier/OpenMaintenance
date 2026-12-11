package attachments

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

// writeFile writes content at the stored relative path rel under the store's
// base directory, creating the directories.
func writeFile(t *testing.T, s *Store, rel, content string) {
	t.Helper()
	abs := s.abs(rel)
	if err := os.MkdirAll(filepath.Dir(abs), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(abs, []byte(content), 0644); err != nil {
		t.Fatal(err)
	}
}

// reference inserts a document row pointing at rel.
func reference(t *testing.T, s *Store, rel string) {
	t.Helper()
	if _, err := s.db.Exec(
		`INSERT INTO equipment_files (equipment_id, file_path, original_name) VALUES (1, ?, 'x')`, rel,
	); err != nil {
		t.Fatal(err)
	}
}

func readFile(t *testing.T, s *Store, rel string) string {
	t.Helper()
	b, err := os.ReadFile(s.abs(rel))
	if err != nil {
		t.Fatalf("read %s: %v", rel, err)
	}
	return string(b)
}

func assertAbsent(t *testing.T, s *Store, rel string) {
	t.Helper()
	if _, err := os.Lstat(s.abs(rel)); !os.IsNotExist(err) {
		t.Errorf("%s should not exist (err = %v)", rel, err)
	}
}

// Issue #84: a file with no DB reference is moved to files/.orphans/, keeping
// its path relative to files/; nothing is deleted.
func TestCleanOrphans_MovesUnreferencedFile(t *testing.T) {
	s := newTestStore(t)
	writeFile(t, s, "files/equipments/5/files/abc.pdf", "orphan bytes")

	got, err := s.CleanOrphans()
	if err != nil {
		t.Fatalf("CleanOrphans: %v", err)
	}

	assertAbsent(t, s, "files/equipments/5/files/abc.pdf")
	if c := readFile(t, s, "files/.orphans/equipments/5/files/abc.pdf"); c != "orphan bytes" {
		t.Errorf("moved content = %q", c)
	}
	if want := []string{"files/equipments/5/files/abc.pdf"}; !reflect.DeepEqual(got.Moved, want) {
		t.Errorf("Moved = %v, want %v", got.Moved, want)
	}
	if got.Skipped {
		t.Error("cleanup should not be skipped")
	}
}

// Issue #84: a file a row references stays where it is.
func TestCleanOrphans_KeepsReferencedFile(t *testing.T) {
	s := newTestStore(t)
	kept := "files/equipments/5/files/kept.pdf"
	writeFile(t, s, kept, "kept bytes")
	reference(t, s, kept)
	writeFile(t, s, "files/equipments/5/files/stray.pdf", "stray")

	got, err := s.CleanOrphans()
	if err != nil {
		t.Fatalf("CleanOrphans: %v", err)
	}

	if c := readFile(t, s, kept); c != "kept bytes" {
		t.Errorf("referenced file content = %q", c)
	}
	assertAbsent(t, s, "files/.orphans/equipments/5/files/kept.pdf")
	if want := []string{"files/equipments/5/files/stray.pdf"}; !reflect.DeepEqual(got.Moved, want) {
		t.Errorf("Moved = %v, want %v", got.Moved, want)
	}
}

// Issue #84: a database that does not match its files/ directory makes every
// newer file look like an orphan, so a missing referenced file skips the whole
// pass.
func TestCleanOrphans_SkippedWhenReferencedFileIsMissing(t *testing.T) {
	s := newTestStore(t)
	reference(t, s, "files/equipments/5/files/gone.pdf")
	writeFile(t, s, "files/equipments/5/files/newer.pdf", "uploaded since the copy")

	got, err := s.CleanOrphans()
	if err != nil {
		t.Fatalf("CleanOrphans: %v", err)
	}

	if !got.Skipped {
		t.Error("cleanup should be skipped")
	}
	if len(got.Moved) != 0 {
		t.Errorf("Moved = %v, want none", got.Moved)
	}
	if c := readFile(t, s, "files/equipments/5/files/newer.pdf"); c != "uploaded since the copy" {
		t.Errorf("file content = %q", c)
	}
	assertAbsent(t, s, "files/.orphans")
}
