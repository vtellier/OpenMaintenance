package attachments

import (
	"io/fs"
	"os"
	"path/filepath"
)

// orphansDir is the directory, under files/, that unreferenced files are
// moved to.
const orphansDir = ".orphans"

// OrphanCleanup is the outcome of CleanOrphans.
type OrphanCleanup struct {
	// Skipped reports that the cleanup did nothing because the database
	// references files that are not on disk.
	Skipped bool
	// Moved lists the relative paths (files/...) of the files moved to
	// files/.orphans/.
	Moved []string
}

// CleanOrphans moves every file under files/ that no attachment row references
// to files/.orphans/.
func (s *Store) CleanOrphans() (OrphanCleanup, error) {
	var result OrphanCleanup
	// The same check as the startup check, run again here: a database that does
	// not match its files/ directory makes every file uploaded since look like
	// an orphan, so any missing file skips the pass.
	check, err := s.CheckFiles()
	if err != nil {
		return result, err
	}
	if len(check.Missing) > 0 {
		result.Skipped = true
		return result, nil
	}
	referenced := map[string]bool{}
	if err := s.eachReferenced(func(rel string) { referenced[rel] = true }); err != nil {
		return result, err
	}
	filesDir := s.abs("files")
	err = filepath.WalkDir(filesDir, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !d.Type().IsRegular() {
			return nil
		}
		rel, err := filepath.Rel(s.baseDir, path)
		if err != nil {
			return err
		}
		if referenced[filepath.ToSlash(rel)] {
			return nil
		}
		target := filepath.Join(filesDir, orphansDir, mustRel(filesDir, path))
		if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
			return err
		}
		if err := os.Rename(path, target); err != nil {
			return err
		}
		result.Moved = append(result.Moved, filepath.ToSlash(rel))
		return nil
	})
	return result, err
}

func mustRel(base, path string) string {
	rel, _ := filepath.Rel(base, path)
	return rel
}
