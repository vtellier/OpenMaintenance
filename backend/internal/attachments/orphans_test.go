package attachments

import (
	"bytes"
	"log"
	"os"
	"path/filepath"
	"reflect"
	"strings"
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

// Issue #84: no files/ directory (nothing attached yet) is fine: nothing
// happens, and nothing is created.
func TestCleanOrphans_NoFilesDirectory(t *testing.T) {
	s := newTestStore(t)

	got, err := s.CleanOrphans()
	if err != nil {
		t.Fatalf("CleanOrphans: %v", err)
	}

	if got.Skipped || len(got.Moved) != 0 {
		t.Errorf("got %+v, want nothing", got)
	}
	assertAbsent(t, s, "files")
}

// Issue #84: files/.orphans/ is not walked: what an earlier pass moved there
// stays where it is, not nested one level deeper.
func TestCleanOrphans_DoesNotWalkOrphansDirectory(t *testing.T) {
	s := newTestStore(t)
	writeFile(t, s, "files/.orphans/equipments/5/files/old.pdf", "from an earlier run")

	got, err := s.CleanOrphans()
	if err != nil {
		t.Fatalf("CleanOrphans: %v", err)
	}

	if len(got.Moved) != 0 {
		t.Errorf("Moved = %v, want none", got.Moved)
	}
	if c := readFile(t, s, "files/.orphans/equipments/5/files/old.pdf"); c != "from an earlier run" {
		t.Errorf("content = %q", c)
	}
	assertAbsent(t, s, "files/.orphans/.orphans")
}

// Issue #84: a target already in files/.orphans/ is never overwritten: both
// files are kept, the newcomer under a suffixed name.
func TestCleanOrphans_NameCollisionKeepsBoth(t *testing.T) {
	s := newTestStore(t)
	writeFile(t, s, "files/.orphans/equipments/5/files/abc.pdf", "first")
	writeFile(t, s, "files/equipments/5/files/abc.pdf", "second")

	if _, err := s.CleanOrphans(); err != nil {
		t.Fatalf("CleanOrphans: %v", err)
	}

	if c := readFile(t, s, "files/.orphans/equipments/5/files/abc.pdf"); c != "first" {
		t.Errorf("existing orphan = %q, want it untouched", c)
	}
	if c := readFile(t, s, "files/.orphans/equipments/5/files/abc.1.pdf"); c != "second" {
		t.Errorf("suffixed orphan = %q", c)
	}
	assertAbsent(t, s, "files/equipments/5/files/abc.pdf")
}

// Issue #84: a new kind of attachment (here a made-up fourth one) is covered
// through the kinds list, without a change to the cleanup.
func TestCleanOrphans_KeepsFilesOfEveryKind(t *testing.T) {
	s := newTestStore(t)
	if _, err := s.db.Exec(`CREATE TABLE other_files (file_path TEXT PRIMARY KEY)`); err != nil {
		t.Fatal(err)
	}
	saved := kinds
	t.Cleanup(func() { kinds = saved })
	kinds = append(append([]*Kind{}, kinds...), &Kind{table: "other_files"})
	rel := "files/equipments/5/tasks/9/p.jpg"
	writeFile(t, s, rel, "photo")
	if _, err := s.db.Exec(`INSERT INTO other_files (file_path) VALUES (?)`, rel); err != nil {
		t.Fatal(err)
	}

	got, err := s.CleanOrphans()
	if err != nil {
		t.Fatalf("CleanOrphans: %v", err)
	}

	if len(got.Moved) != 0 {
		t.Errorf("Moved = %v, want none", got.Moved)
	}
	readFile(t, s, rel)
}

// Issue #84: a backup directory configured inside files/ holds archives, not
// attachments: it is not walked, or the backups would be moved away.
func TestCleanOrphans_LeavesSkippedDirectoryAlone(t *testing.T) {
	s := newTestStore(t)
	writeFile(t, s, "files/backups/maintenance.20261211-000000.tar.gz", "archive")
	writeFile(t, s, "files/equipments/5/files/stray.pdf", "stray")

	got, err := s.CleanOrphans(s.abs("files/backups"))
	if err != nil {
		t.Fatalf("CleanOrphans: %v", err)
	}

	if c := readFile(t, s, "files/backups/maintenance.20261211-000000.tar.gz"); c != "archive" {
		t.Errorf("backup content = %q", c)
	}
	if want := []string{"files/equipments/5/files/stray.pdf"}; !reflect.DeepEqual(got.Moved, want) {
		t.Errorf("Moved = %v, want %v", got.Moved, want)
	}
}

// Issue #84: "referenced" is decided by file identity, as the skip rule does:
// a stored path the OS resolves to a file that exists must keep that file,
// whatever its spelling (a "./" or a doubled separator) or the directory
// symlink it goes through.
func TestCleanOrphans_KeepsFileReferencedUnderAnotherSpelling(t *testing.T) {
	tests := []struct {
		name string
		rel  string // the path stored in the row
	}{
		{"dot segment", "files/equipments/5/files/./kept.pdf"},
		{"doubled separator", "files/equipments/5//files/kept.pdf"},
		{"through a symlinked directory", "files/alias/kept.pdf"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := newTestStore(t)
			real := "files/equipments/5/files/kept.pdf"
			writeFile(t, s, real, "kept bytes")
			if err := os.Symlink(s.abs("files/equipments/5/files"), s.abs("files/alias")); err != nil {
				t.Fatal(err)
			}
			reference(t, s, tt.rel)

			got, err := s.CleanOrphans()
			if err != nil {
				t.Fatalf("CleanOrphans: %v", err)
			}

			if got.Skipped || len(got.Moved) != 0 {
				t.Errorf("got %+v, want nothing moved", got)
			}
			if c := readFile(t, s, real); c != "kept bytes" {
				t.Errorf("content = %q", c)
			}
		})
	}
}

// Issue #84: the skipped directories are matched by identity: a backup.path
// given through a symlink, or as an unclean path, is still left alone.
func TestCleanOrphans_LeavesSkippedDirectoryAloneWhateverItsSpelling(t *testing.T) {
	tests := []struct {
		name string
		skip func(s *Store, t *testing.T) string
	}{
		{"unclean path", func(s *Store, _ *testing.T) string {
			return s.abs("files/equipments/../backups") + string(filepath.Separator) + "."
		}},
		{"through a symlink", func(s *Store, t *testing.T) string {
			link := filepath.Join(t.TempDir(), "link")
			if err := os.Symlink(s.abs("files/backups"), link); err != nil {
				t.Fatal(err)
			}
			return link
		}},
		{"relative path", func(s *Store, t *testing.T) string {
			wd, err := os.Getwd()
			if err != nil {
				t.Fatal(err)
			}
			rel, err := filepath.Rel(wd, s.abs("files/backups"))
			if err != nil {
				t.Skip("no relative path to the temp directory")
			}
			return rel
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := newTestStore(t)
			archive := "files/backups/maintenance.20261211-000000.tar.gz"
			writeFile(t, s, archive, "archive")

			got, err := s.CleanOrphans(tt.skip(s, t))
			if err != nil {
				t.Fatalf("CleanOrphans: %v", err)
			}

			if len(got.Moved) != 0 {
				t.Errorf("Moved = %v, want none", got.Moved)
			}
			if c := readFile(t, s, archive); c != "archive" {
				t.Errorf("archive content = %q", c)
			}
		})
	}
}

// Issue #84: the .orphans/ directory is skipped by identity too, so a
// differently spelled name for it (a symlinked files/, say) does not matter.
func TestCleanOrphans_DoesNotWalkOrphansDirectoryBehindSymlinkedFiles(t *testing.T) {
	s := newTestStore(t)
	real := t.TempDir()
	if err := os.Symlink(real, s.abs("files")); err != nil {
		t.Fatal(err)
	}
	old := filepath.Join(real, ".orphans", "equipments", "5", "files", "old.pdf")
	if err := os.MkdirAll(filepath.Dir(old), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(old, []byte("earlier"), 0644); err != nil {
		t.Fatal(err)
	}

	got, err := s.CleanOrphans()
	if err != nil {
		t.Fatalf("CleanOrphans: %v", err)
	}

	if len(got.Moved) != 0 {
		t.Errorf("Moved = %v, want none", got.Moved)
	}
	if _, err := os.Stat(old); err != nil {
		t.Errorf("old orphan: %v", err)
	}
}

// Issue #84: a directory under files/ that cannot be read (the lost+found of a
// volume root) is skipped with a warning; it must not fail the pass at every
// startup, and the other files are still processed.
func TestCleanOrphans_SkipsUnreadableDirectory(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root reads any directory")
	}
	s := newTestStore(t)
	locked := s.abs("files/lost+found")
	if err := os.MkdirAll(locked, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(locked, 0); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(locked, 0755) })
	writeFile(t, s, "files/equipments/5/files/stray.pdf", "stray")

	var logged bytes.Buffer
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })

	got, err := s.CleanOrphans()
	if err != nil {
		t.Fatalf("CleanOrphans: %v", err)
	}

	if want := []string{"files/equipments/5/files/stray.pdf"}; !reflect.DeepEqual(got.Moved, want) {
		t.Errorf("Moved = %v, want %v", got.Moved, want)
	}
	if c := readFile(t, s, "files/.orphans/equipments/5/files/stray.pdf"); c != "stray" {
		t.Errorf("moved content = %q", c)
	}
	if n := strings.Count(logged.String(), "\n"); n != 1 || !strings.Contains(logged.String(), "lost+found") {
		t.Errorf("log lines = %d, want 1 warning naming lost+found (log: %q)", n, logged.String())
	}
}
