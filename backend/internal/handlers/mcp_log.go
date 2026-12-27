package handlers

import (
	"encoding/json"
	"log"
	"strconv"
	"strings"

	"github.com/vtellier/OpenMaintenance/internal/db"
)

// logChange writes the one line of a change made through an access token
// (doc/mcp.md, "Log"): who, with which tool, and the kind and ids of the
// rows. Never the token, nor anything a row holds. The names are quoted and
// escaped, so that they cannot forge a line or a field.
//
// The kind and the ids are read from the request and its answer: path is
// "/spaces/{slug}/{rows}…" or "/{rows}/{id}…", and the answer is the row
// written, or holds the list of them.
func logChange(use db.TokenUse, tool, path string, answer []byte) {
	path, _, _ = strings.Cut(path, "?")
	parts := strings.Split(strings.TrimPrefix(path, "/"), "/")
	rows, pathID := parts[0], 0
	if rows == "spaces" && len(parts) > 2 {
		rows = parts[2]
	} else if len(parts) > 1 {
		pathID, _ = strconv.Atoi(parts[1])
	}

	type row struct {
		ID int `json:"id"`
	}
	var one row
	var lists map[string]json.RawMessage
	var list []row
	// An answer with no body, such as a delete's, leaves the path's id.
	_ = json.Unmarshal(answer, &one)
	_ = json.Unmarshal(answer, &lists)
	_ = json.Unmarshal(lists[rows], &list)

	ids := []string{}
	for _, r := range list {
		ids = append(ids, strconv.Itoa(r.ID))
	}
	if len(ids) == 0 {
		id := one.ID
		if id == 0 {
			id = pathID
		}
		if id != 0 {
			ids = append(ids, strconv.Itoa(id))
		}
	}
	log.Printf("mcp: change: account=%q token=%q tool=%s kind=%s ids=%s",
		use.Account.Username, use.Name, tool, strings.TrimSuffix(rows, "s"), strings.Join(ids, ","))
}
