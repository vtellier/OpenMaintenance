package attachments

import (
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path"
	"path/filepath"
	"strings"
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
	// files/.orphans/, in path order.
	Moved []string
}

// CleanOrphans moves every file under files/ that no attachment row references
// (by file identity, not by the spelling of the stored path) to files/.orphans/, keeping its path relative to files/. It deletes nothing:
// the operator empties files/.orphans/ by hand. Files already in
// files/.orphans/ are not walked, and a target that already exists is never
// overwritten: the newcomer gets a numeric suffix before its extension
// (abc.pdf becomes abc.1.pdf). Directories left empty are left alone, and
// anything that is not a regular file (a symlink) is not touched. A directory
// that cannot be read is skipped with a warning.
//
// The pass is skipped when a referenced file is missing from disk: the
// database then does not match its files/ directory, and every file uploaded
// since would look like an orphan. A missing files/ directory is fine.
//
// skipDirs are directories that are not walked, whatever their spelling: the
// backup directory, should it live inside files/.
//
// A file that cannot be moved stays where it is; the others are still moved
// and the returned error joins the failures.
func (s *Store) CleanOrphans(skipDirs ...string) (OrphanCleanup, error) {
	var result OrphanCleanup
	check, err := s.CheckFiles()
	if err != nil {
		return result, err
	}
	if len(check.Missing) > 0 {
		result.Skipped = true
		return result, nil
	}
	// A file is referenced when it is the file a row's path leads to, however
	// that path is spelled: the same test as the missing-file check above, which
	// stats it. Files are compared by identity (os.SameFile), bucketed by size.
	referenced := map[int64][]os.FileInfo{}
	if err := s.eachReferenced(func(rel string) {
		if info, err := os.Stat(s.abs(rel)); err == nil {
			referenced[info.Size()] = append(referenced[info.Size()], info)
		}
	}); err != nil {
		return result, err
	}

	// files/ may itself be a symlink to another volume: walk its target.
	root, err := filepath.EvalSymlinks(s.abs("files"))
	if errors.Is(err, fs.ErrNotExist) {
		return result, nil
	}
	if err != nil {
		return result, err
	}

	// Skipped directories are matched by identity (os.SameFile), not by path:
	// a case-insensitive volume or a bind mount can spell the same directory
	// differently.
	var skip []os.FileInfo
	for _, dir := range append([]string{filepath.Join(root, orphansDir)}, skipDirs...) {
		if dir == "" {
			continue
		}
		if info, err := os.Stat(dir); err == nil && info.IsDir() {
			skip = append(skip, info)
		}
	}

	var orphans []string // slash paths relative to files/
	err = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			// A directory that cannot be read (the lost+found of a volume
			// root) is left alone, or the pass would fail at every startup.
			if d != nil && d.IsDir() && p != root && errors.Is(err, fs.ErrPermission) {
				log.Printf("warning: orphan cleanup: skipping unreadable directory %s: %v", p, err)
				return filepath.SkipDir
			}
			return err
		}
		if d.IsDir() {
			info, err := d.Info()
			if err != nil {
				return err
			}
			for _, dir := range skip {
				if os.SameFile(info, dir) {
					return filepath.SkipDir
				}
			}
			return nil
		}
		if !d.Type().IsRegular() {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		for _, ref := range referenced[info.Size()] {
			if os.SameFile(info, ref) {
				return nil
			}
		}
		rel, err := filepath.Rel(root, p)
		if err != nil {
			return err
		}
		orphans = append(orphans, filepath.ToSlash(rel))
		return nil
	})
	if err != nil {
		return result, err
	}

	var failures []error
	for _, rel := range orphans {
		if err := moveToOrphans(root, rel); err != nil {
			failures = append(failures, err)
			continue
		}
		result.Moved = append(result.Moved, "files/"+rel)
	}
	return result, errors.Join(failures...)
}

// moveToOrphans moves root/rel to root/.orphans/rel, or to a suffixed name
// when that is taken.
func moveToOrphans(root, rel string) error {
	target := filepath.Join(root, orphansDir, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
		return err
	}
	target, err := freeName(target)
	if err != nil {
		return err
	}
	if err := os.Rename(filepath.Join(root, filepath.FromSlash(rel)), target); err != nil {
		return fmt.Errorf("moving %s to %s: %w", path.Join("files", rel), orphansDir, err)
	}
	return nil
}

// freeName returns name, or name with ".1", ".2"... before its extension, for
// the first one that does not exist.
func freeName(name string) (string, error) {
	ext := filepath.Ext(name)
	stem := strings.TrimSuffix(name, ext)
	candidate := name
	for n := 1; ; n++ {
		_, err := os.Lstat(candidate)
		if errors.Is(err, fs.ErrNotExist) {
			return candidate, nil
		}
		if err != nil {
			return "", err
		}
		candidate = fmt.Sprintf("%s.%d%s", stem, n, ext)
	}
}
