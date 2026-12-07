package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Issue #232: the backend dependency check fails on a reachable finding that
// no waiver covers, and on nothing else. Inputs are recorded outputs of
// `govulncheck -format json ./...` (testdata/), not the live tool.
func TestRun_Govulncheck(t *testing.T) {
	// Waiver files shared with frontend/audit-check.test.ts, so the two parsers
	// accept and reject the same lines. A "@" prefix names one of them.
	const shared = "@../../../.github/testdata/"
	const waiverHeader = "# a comment\n\n"
	tests := []struct {
		name       string
		input      string
		waivers    string
		wantCode   int
		wantStdout []string
		wantStderr []string
	}{
		{
			name:       "clean run passes",
			input:      "testdata/clean.json",
			wantCode:   0,
			wantStdout: []string{"no reachable vulnerabilities"},
		},
		{
			name:       "reachable finding fails and names the advisory",
			input:      "testdata/finding.json",
			wantCode:   1,
			wantStderr: []string{"GO-2026-6883", "github.com/labstack/echo/v4@v4.15.2", "v4.16.0"},
		},
		{
			name:       "finding waived by its GO id passes",
			input:      "testdata/finding-nofix.json",
			waivers:    waiverHeader + "GO-2026-6883 2026-12-08 no fixed version yet\n",
			wantCode:   0,
			wantStdout: []string{"GO-2026-6883", "waived"},
		},
		{
			name:       "the shared valid waivers file covers the finding",
			input:      "testdata/finding-nofix.json",
			waivers:    shared + "waivers-valid.txt",
			wantCode:   0,
			wantStdout: []string{"waived"},
		},
		{
			name:       "finding waived by its GHSA alias passes",
			input:      "testdata/finding-nofix.json",
			waivers:    "GHSA-v753-g4cw-jm48 2026-12-08 no fixed version yet\n",
			wantCode:   0,
			wantStdout: []string{"waived"},
		},
		{
			name:       "waived finding that has a fixed version fails: remove the waiver",
			input:      "testdata/finding.json",
			waivers:    "GO-2026-6883 2026-12-08 no fixed version yet\n",
			wantCode:   1,
			wantStderr: []string{"GO-2026-6883", "v4.16.0", "remove the waiver"},
		},
		{
			name:       "waiver for another advisory does not cover the finding",
			input:      "testdata/finding.json",
			waivers:    "GO-2026-0001 2026-12-08 unrelated\n",
			wantCode:   1,
			wantStderr: []string{"GO-2026-6883"},
		},
		{
			name:       "waiver line with no reason fails",
			input:      "testdata/clean.json",
			waivers:    shared + "waivers-no-reason.txt",
			wantCode:   1,
			wantStderr: []string{"line 1", "reason"},
		},
		{
			name:       "waiver line with a bad date fails",
			input:      "testdata/clean.json",
			waivers:    shared + "waivers-bad-date.txt",
			wantCode:   1,
			wantStderr: []string{"line 2", "date"},
		},
		{
			name:       "waiver line with an unknown id fails",
			input:      "testdata/clean.json",
			waivers:    shared + "waivers-unknown-id.txt",
			wantCode:   1,
			wantStderr: []string{"line 1", "advisory ID"},
		},
		{
			name:       "malformed waiver fails even when the run is otherwise waived",
			input:      "testdata/finding.json",
			waivers:    shared + "waivers-malformed-second.txt",
			wantCode:   1,
			wantStderr: []string{"line 2"},
		},
		{
			name:       "output that is not govulncheck JSON fails",
			input:      "testdata/not-json.txt",
			wantCode:   1,
			wantStderr: []string{"govulncheck output"},
		},
		{
			name:       "empty output fails instead of counting as clean",
			input:      "testdata/empty.json",
			wantCode:   1,
			wantStderr: []string{"govulncheck output"},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			waiverFile := filepath.Join(t.TempDir(), "waivers.txt")
			if path, ok := strings.CutPrefix(tt.waivers, "@"); ok {
				waiverFile = path
			} else if err := os.WriteFile(waiverFile, []byte(tt.waivers), 0o600); err != nil {
				t.Fatal(err)
			}
			var stdout, stderr bytes.Buffer
			code := run([]string{"-input", tt.input, "-waivers", waiverFile}, &stdout, &stderr)
			if code != tt.wantCode {
				t.Fatalf("exit code = %d, want %d\nstdout: %s\nstderr: %s", code, tt.wantCode, stdout.String(), stderr.String())
			}
			for _, want := range tt.wantStdout {
				if !strings.Contains(stdout.String(), want) {
					t.Errorf("stdout lacks %q: %s", want, stdout.String())
				}
			}
			for _, want := range tt.wantStderr {
				if !strings.Contains(stderr.String(), want) {
					t.Errorf("stderr lacks %q: %s", want, stderr.String())
				}
			}
		})
	}
}

// Issue #232: a missing waivers file is an error, not "no waivers": the path
// is the contract with CI.
func TestRun_MissingWaiversFile(t *testing.T) {
	var stdout, stderr bytes.Buffer
	code := run([]string{"-input", "testdata/clean.json", "-waivers", filepath.Join(t.TempDir(), "absent.txt")}, &stdout, &stderr)
	if code != 1 {
		t.Fatalf("exit code = %d, want 1", code)
	}
}
