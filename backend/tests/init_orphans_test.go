package tests

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/vtellier/OpenMaintenance/internal/db"
)

// Issue #84: startup moves unreferenced files to files/.orphans/ after the
// startup backup, so the backup still archives them where they were.
func TestInitDB_MovesOrphansAfterTheBackup(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "maintenance.db")
	backupDir := filepath.Join(dir, "backups")
	kept := "files/equipments/1/files/kept.pdf"
	seedAttachedFiles(t, dbPath, []attachedFile{{kept, true}}, nil)
	stray := "files/equipments/1/interventions/9/stray.jpg"
	writeFile(t, filepath.Join(dir, filepath.FromSlash(stray)), []byte("stray"))
	logs := captureLog(t)

	conn, err := db.InitDB(dbPath, "test", db.BackupConfig{Enabled: true, Path: backupDir, Keep: 7})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	conn.Close()

	assertExists(t, filepath.Join(dir, filepath.FromSlash(stray)), false)
	assertExists(t, filepath.Join(dir, "files", ".orphans", "equipments", "1", "interventions", "9", "stray.jpg"), true)
	assertExists(t, filepath.Join(dir, filepath.FromSlash(kept)), true)

	entries, err := readBackupArchive(onlyBackup(t, backupDir))
	if err != nil {
		t.Fatalf("read backup: %v", err)
	}
	if _, ok := entries[stray]; !ok {
		t.Errorf("backup lacks %s, which the cleanup moved after it (archive holds %v)", stray, entryNames(entries))
	}
	for _, want := range []string{"moved 1 unreferenced file", stray} {
		if !strings.Contains(logs.String(), want) {
			t.Errorf("log %q does not mention %q", logs.String(), want)
		}
	}
}

// Issue #84: a referenced file missing from disk means the database does not
// match its files/ directory: nothing is moved.
func TestInitDB_LeavesOrphansWhenAReferencedFileIsMissing(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "maintenance.db")
	seedAttachedFiles(t, dbPath, []attachedFile{
		{"files/equipments/1/files/a.pdf", true},
		{"files/equipments/1/files/gone.pdf", false},
	}, nil)
	newer := filepath.Join(dir, "files", "equipments", "1", "files", "newer.pdf")
	writeFile(t, newer, []byte("uploaded since the copy"))

	conn, err := db.InitDB(dbPath, "test", db.BackupConfig{})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	conn.Close()

	assertExists(t, newer, true)
	if _, err := os.Stat(filepath.Join(dir, "files", ".orphans")); !os.IsNotExist(err) {
		t.Errorf("files/.orphans should not exist (err = %v)", err)
	}
}

// Issue #84: a backup directory inside files/ is not cleaned: the archives
// stay where the backup rotation looks for them.
func TestInitDB_LeavesABackupDirectoryInsideFilesAlone(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "maintenance.db")
	backupDir := filepath.Join(dir, "files", "backups")
	seedAttachedFiles(t, dbPath, nil, nil)
	older := filepath.Join(backupDir, "maintenance.20200101-000000.tar.gz")
	writeFile(t, older, []byte("older backup"))

	conn, err := db.InitDB(dbPath, "test", db.BackupConfig{Enabled: true, Path: backupDir, Keep: 7})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	conn.Close()

	assertExists(t, older, true)
	if got := backupNames(t, backupDir); len(got) != 2 {
		t.Errorf("backup dir = %v, want the older archive and the new one", got)
	}
	assertExists(t, filepath.Join(dir, "files", ".orphans"), false)
}
