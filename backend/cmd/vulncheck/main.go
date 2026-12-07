// Command vulncheck is the backend's dependency check (#232). It runs
// govulncheck, skips the advisories that .github/vulnerability-waivers.txt
// waives, and exits 1 on any other reachable finding.
//
// It reads govulncheck's JSON stream rather than its exit code: in JSON mode
// govulncheck exits 0 even with findings. A finding counts only when its trace
// reaches a function (symbol level), as in govulncheck's text mode; a
// vulnerable module or package the code never calls is not reported.
//
// Run from backend/ (or `make vulncheck` from the repo root). Standard library
// only: govulncheck itself runs through `go run` at a pinned version, so it
// never enters go.mod.
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"regexp"
	"sort"
	"strings"
	"time"
)

// govulncheckCmd is pinned so a CI run is reproducible; the vulnerability
// database it reads is always current.
var govulncheckCmd = []string{"go", "run", "golang.org/x/vuln/cmd/govulncheck@v1.10.0", "-format", "json", "./..."}

const defaultWaivers = "../.github/vulnerability-waivers.txt"

var advisoryID = regexp.MustCompile(`^(GO-[0-9]{4}-[0-9]{4,}|GHSA(-[23456789cfghjmpqrvwx]{4}){3})$`)

type waiver struct {
	id     string
	date   string
	reason string
}

// parseWaivers reads one waiver per line: "<advisory ID> <YYYY-MM-DD> <reason>".
// Blank lines and lines starting with # are skipped. Any other malformed line
// is an error naming its line number: a typo must not silently waive nothing
// (or hide a finding behind a half-written line).
func parseWaivers(text string) ([]waiver, error) {
	var out []waiver
	for i, line := range strings.Split(text, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		n := i + 1
		fields := strings.Fields(line)
		if !advisoryID.MatchString(fields[0]) {
			return nil, fmt.Errorf("waivers line %d: %q is not an advisory ID (GO-YYYY-NNNN or GHSA-xxxx-xxxx-xxxx)", n, fields[0])
		}
		if len(fields) < 2 {
			return nil, fmt.Errorf("waivers line %d: missing date (YYYY-MM-DD) and reason", n)
		}
		if _, err := time.Parse("2006-01-02", fields[1]); err != nil {
			return nil, fmt.Errorf("waivers line %d: %q is not a date (YYYY-MM-DD)", n, fields[1])
		}
		if len(fields) < 3 {
			return nil, fmt.Errorf("waivers line %d: missing reason", n)
		}
		out = append(out, waiver{id: fields[0], date: fields[1], reason: strings.Join(fields[2:], " ")})
	}
	return out, nil
}

type finding struct {
	id      string
	summary string
	found   []string
	fixed   map[string]bool
}

// message is one object of govulncheck's JSON stream, reduced to what the
// check reads.
type message struct {
	Config  *json.RawMessage `json:"config"`
	OSV     *osvEntry        `json:"osv"`
	Finding *struct {
		OSV          string `json:"osv"`
		FixedVersion string `json:"fixed_version"`
		Trace        []struct {
			Module   string `json:"module"`
			Version  string `json:"version"`
			Function string `json:"function"`
		} `json:"trace"`
	} `json:"finding"`
}

type osvEntry struct {
	ID      string   `json:"id"`
	Aliases []string `json:"aliases"`
	Summary string   `json:"summary"`
}

// readFindings returns the reachable findings of a govulncheck JSON stream,
// each with the IDs it answers to (its own and its aliases).
func readFindings(r io.Reader) ([]*finding, map[string][]string, error) {
	dec := json.NewDecoder(r)
	osvs := map[string]*osvEntry{}
	byID := map[string]*finding{}
	sawConfig := false
	for {
		var m message
		if err := dec.Decode(&m); err == io.EOF {
			break
		} else if err != nil {
			return nil, nil, fmt.Errorf("cannot read govulncheck output: %w", err)
		}
		switch {
		case m.Config != nil:
			sawConfig = true
		case m.OSV != nil:
			osvs[m.OSV.ID] = m.OSV
		case m.Finding != nil && len(m.Finding.Trace) > 0 && m.Finding.Trace[0].Function != "":
			f := byID[m.Finding.OSV]
			if f == nil {
				f = &finding{id: m.Finding.OSV, fixed: map[string]bool{}}
				byID[f.id] = f
			}
			top := m.Finding.Trace[0]
			module := top.Module + "@" + top.Version
			if top.Module == "stdlib" {
				module = "Go standard library " + top.Version
			}
			f.found = append(f.found, module)
			if m.Finding.FixedVersion != "" {
				f.fixed[m.Finding.FixedVersion] = true
			}
		}
	}
	// A run that never said it started (empty, or cut short) proves nothing.
	if !sawConfig {
		return nil, nil, errors.New("cannot read govulncheck output: no config message, so the scan did not run")
	}
	aliases := map[string][]string{}
	var out []*finding
	for id, f := range byID {
		if o := osvs[id]; o != nil {
			f.summary = o.Summary
			aliases[id] = append([]string{id}, o.Aliases...)
		} else {
			aliases[id] = []string{id}
		}
		out = append(out, f)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].id < out[j].id })
	return out, aliases, nil
}

func run(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("vulncheck", flag.ContinueOnError)
	fs.SetOutput(stderr)
	input := fs.String("input", "", "read this govulncheck JSON file instead of running govulncheck")
	waiversPath := fs.String("waivers", defaultWaivers, "waivers file")
	if err := fs.Parse(args); err != nil {
		return 2
	}

	text, err := os.ReadFile(*waiversPath)
	if err != nil {
		fmt.Fprintf(stderr, "vulncheck: %v\n", err)
		return 1
	}
	waivers, err := parseWaivers(string(text))
	if err != nil {
		fmt.Fprintf(stderr, "vulncheck: %v\n", err)
		return 1
	}

	var raw []byte
	if *input != "" {
		raw, err = os.ReadFile(*input)
	} else {
		raw, err = runGovulncheck(stderr)
	}
	if err != nil {
		fmt.Fprintf(stderr, "vulncheck: %v\n", err)
		return 1
	}
	findings, aliases, err := readFindings(bytes.NewReader(raw))
	if err != nil {
		fmt.Fprintf(stderr, "vulncheck: %v\n", err)
		return 1
	}

	waived := map[string]waiver{}
	for _, w := range waivers {
		waived[w.id] = w
	}
	failed := 0
	for _, f := range findings {
		var w *waiver
		for _, id := range aliases[f.id] {
			if x, ok := waived[id]; ok {
				w = &x
				break
			}
		}
		if w != nil && len(f.fixed) > 0 {
			// The waiver is for an advisory with no fix: a fix has shipped.
			failed++
			fmt.Fprintf(stderr, "%s: waived by %s, but fixed in %s. Update the dependency and remove the waiver from .github/vulnerability-waivers.txt\n    found in %s\n", f.id, w.id, fixedIn(f), strings.Join(unique(f.found), ", "))
			continue
		}
		if w != nil {
			fmt.Fprintf(stdout, "%s waived (%s on %s: %s)\n", f.id, w.id, w.date, w.reason)
			continue
		}
		failed++
		fmt.Fprintf(stderr, "%s: %s\n    found in %s\n    fixed in %s\n", f.id, f.summary, strings.Join(unique(f.found), ", "), fixedIn(f))
	}
	if failed > 0 {
		fmt.Fprintf(stderr, "vulncheck: %d reachable vulnerabilities with no valid waiver. Update the dependency, or waive an advisory with no fix in .github/vulnerability-waivers.txt\n", failed)
		return 1
	}
	if len(findings) == 0 {
		fmt.Fprintln(stdout, "vulncheck: no reachable vulnerabilities")
	}
	return 0
}

func runGovulncheck(stderr io.Writer) ([]byte, error) {
	cmd := exec.Command(govulncheckCmd[0], govulncheckCmd[1:]...)
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = stderr
	// govulncheck exits 0 in JSON mode, so a failure here is the tool's own.
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("running govulncheck: %w", err)
	}
	return out.Bytes(), nil
}

func unique(in []string) []string {
	seen := map[string]bool{}
	var out []string
	for _, s := range in {
		if !seen[s] {
			seen[s] = true
			out = append(out, s)
		}
	}
	return out
}

func fixedIn(f *finding) string {
	if len(f.fixed) == 0 {
		return "no fixed version yet (waive it)"
	}
	var v []string
	for s := range f.fixed {
		v = append(v, s)
	}
	sort.Strings(v)
	return strings.Join(v, ", ")
}

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}
