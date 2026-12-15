package db

import (
	"path/filepath"
	"slices"
	"testing"

	"github.com/vtellier/OpenMaintenance/internal/attachments"
)

// Issue #84: the orphan cleanup moves every file no registered kind
// references. A table of attached files that is not registered in the
// attachments module would have all its files moved at every startup, so every
// table with a file_path column must be covered by a kind.
func TestEveryFilePathTableIsAnAttachmentKind(t *testing.T) {
	database, err := InitDB(filepath.Join(t.TempDir(), "test.db"), "test", BackupConfig{Enabled: false})
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	defer database.Close()

	rows, err := database.Query(`
		SELECT m.name FROM sqlite_master m, pragma_table_info(m.name) c
		WHERE m.type = 'table' AND c.name = 'file_path' ORDER BY m.name`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var found []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			t.Fatal(err)
		}
		found = append(found, name)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if len(found) == 0 {
		t.Fatal("no table with a file_path column: the query is wrong")
	}

	registered := attachments.Tables()
	for _, table := range found {
		if !slices.Contains(registered, table) {
			t.Errorf("table %s has a file_path column but no kind in attachments (kinds), so its files would be moved to .orphans/ at every startup; register its Kind", table)
		}
	}
}
