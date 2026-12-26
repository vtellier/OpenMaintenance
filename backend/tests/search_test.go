package tests

import (
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// Issue #318: GET /api/spaces/{slug}/search finds the four kinds of rows of
// the space, with their passage, order and limits, refuses a query too short
// or too long, and finds nothing of another space (doc/gui/search.md).
//
// The tests decode the answer into their own types: the JSON is the contract.

type searchPiece struct {
	Text  string `json:"text"`
	Match bool   `json:"match"`
}

type searchItem struct {
	ID               int           `json:"id"`
	URL              string        `json:"url"`
	Name             string        `json:"name"`
	EquipmentID      int           `json:"equipment_id"`
	EquipmentName    string        `json:"equipment_name"`
	PhotoURL         string        `json:"photo_url"`
	Icon             string        `json:"icon"`
	MimeType         string        `json:"mime_type"`
	FileMissing      bool          `json:"file_missing"`
	DueStatus        string        `json:"due_status"`
	NextDueDate      string        `json:"next_due_date"`
	DueTrigger       string        `json:"due_trigger"`
	DueInDays        *int          `json:"due_in_days"`
	Urgency          *float64      `json:"urgency"`
	Date             string        `json:"date"`
	DecommissionedAt *string       `json:"decommissioned_at"`
	Passage          []searchPiece `json:"passage"`
}

type searchSection struct {
	Total int          `json:"total"`
	Items []searchItem `json:"items"`
}

type searchResults struct {
	Tasks         searchSection `json:"tasks"`
	Equipments    searchSection `json:"equipments"`
	Documents     searchSection `json:"documents"`
	Interventions searchSection `json:"interventions"`
}

func search(t *testing.T, e *echo.Echo, who *http.Cookie, slug string, q url.Values) searchResults {
	t.Helper()
	rec := as(e, who, http.MethodGet, "/api/spaces/"+slug+"/search?"+q.Encode(), nil)
	return decode[searchResults](t, rec, http.StatusOK)
}

func searchError(t *testing.T, e *echo.Echo, who *http.Cookie, slug string, q url.Values, wantCode int) string {
	t.Helper()
	rec := as(e, who, http.MethodGet, "/api/spaces/"+slug+"/search?"+q.Encode(), nil)
	if rec.Code != wantCode {
		t.Fatalf("got %d (%s), want %d", rec.Code, rec.Body.String(), wantCode)
	}
	return errorOf(t, rec)
}

func seedSearchEquipment(t *testing.T, h *handlers.Handler, name, description string, commissionedAt *string, groupID *int) models.Equipment {
	t.Helper()
	eq := models.Equipment{Name: name, Description: description, CommissionedAt: commissionedAt, GroupID: groupID}
	if err := db.CreateEquipment(h.DB, openSpace(t, h.DB), &eq); err != nil {
		t.Fatalf("CreateEquipment: %v", err)
	}
	return eq
}

func seedSearchTask(t *testing.T, h *handlers.Handler, equipmentID int, name, description string, months int) models.Task {
	t.Helper()
	task := models.Task{EquipmentID: equipmentID, Name: name, Description: description, MonthsInterval: &months}
	if err := db.CreateTask(h.DB, openSpace(t, h.DB).ID, &task); err != nil {
		t.Fatalf("CreateTask: %v", err)
	}
	return task
}

func seedSearchIntervention(t *testing.T, h *handlers.Handler, inv *models.Intervention) models.Intervention {
	t.Helper()
	if err := db.CreateIntervention(h.DB, openSpace(t, h.DB).ID, inv); err != nil {
		t.Fatalf("CreateIntervention: %v", err)
	}
	return *inv
}

// seedSearchDocument stores a document row and its file, at a chosen upload
// time so the order of the results does not depend on the clock.
func seedSearchDocument(t *testing.T, h *handlers.Handler, dir string, equipmentID int, storedName, originalName string, uploadedAt time.Time) {
	t.Helper()
	rel := fmt.Sprintf("files/equipments/%d/files/%s", equipmentID, storedName)
	abs := filepath.Join(dir, rel)
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	if err := os.WriteFile(abs, []byte("%PDF-1.4 manual"), 0o644); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}
	if _, err := h.DB.Exec(
		`INSERT INTO equipment_files (equipment_id, file_path, original_name, uploaded_at) VALUES (?, ?, ?, ?)`,
		equipmentID, rel, originalName, uploadedAt,
	); err != nil {
		t.Fatalf("insert equipment_files: %v", err)
	}
}

func daysBefore(n int) string { return testClock.AddDate(0, 0, -n).Format(time.DateOnly) }

// The four kinds of result, each found by the fields doc/gui/search.md lists,
// with the passage, the equipment and the picture its row shows.
func TestSearchSpace_FindsTheFourKinds(t *testing.T) {
	e, h, dir := newTestServer(t)
	useTestClock(h)

	group := models.Group{Name: "Winches"}
	if err := db.CreateGroup(h.DB, openSpace(t, h.DB), &group); err != nil {
		t.Fatalf("CreateGroup: %v", err)
	}
	commissioned := daysBefore(365)
	eq := seedSearchEquipment(t, h, "Engine", "Diesel engine", &commissioned, &group.ID)

	// The equipment's photo: the picture of its rows that have none of their own.
	rec := uploadMethod(e, nil, http.MethodPut, "/api/equipments/"+itoa(eq.ID)+"/photo", "e.png", pngBytes)
	photo := decode[map[string]any](t, rec, http.StatusOK)
	eqPhotoURL := "/api/equipments/" + itoa(eq.ID) + "/photo/" + photo["name"].(string)

	task := seedSearchTask(t, h, eq.ID, "Oil change", "Replace the oil filter", 6)
	taskID, eqID := task.ID, eq.ID
	comments, location, performedBy := "Filter changed", "Marina", "Alice"
	label := "Hélice repair"
	// Done 200 days ago: the task's date baseline, so its 6-month interval is
	// overdue.
	seedSearchIntervention(t, h, &models.Intervention{
		TaskID: &taskID, EquipmentID: &eqID, Date: daysBefore(200),
		Comments: &comments, Location: &location, PerformedBy: &performedBy,
	})
	seedSearchIntervention(t, h, &models.Intervention{
		EquipmentID: &eqID, ExceptionalLabel: &label, Date: daysBefore(1),
	})
	seedSearchDocument(t, h, dir, eq.ID, "abc123.pdf", "Engine manual.pdf", testClock)

	t.Run("task, by name, with its due fields and its equipment's picture", func(t *testing.T) {
		got := search(t, e, nil, "my-space", url.Values{"q": {"oil"}})
		if got.Tasks.Total != 1 || len(got.Tasks.Items) != 1 {
			t.Fatalf("tasks = %+v, want the one task", got.Tasks)
		}
		item := got.Tasks.Items[0]
		if item.ID != task.ID || item.Name != "Oil change" {
			t.Errorf("task item = %+v, want id %d Oil change", item, task.ID)
		}
		if item.EquipmentID != eq.ID || item.EquipmentName != "Engine" {
			t.Errorf("task item's equipment = %d %q, want %d Engine", item.EquipmentID, item.EquipmentName, eq.ID)
		}
		if item.DueStatus != "overdue" || item.DueTrigger != "months" || item.NextDueDate == "" {
			t.Errorf("task item's due fields = %q %q %q, want overdue, months, a date",
				item.DueStatus, item.DueTrigger, item.NextDueDate)
		}
		if item.PhotoURL != eqPhotoURL {
			t.Errorf("task item's photo = %q, want its equipment's %q", item.PhotoURL, eqPhotoURL)
		}
		want := []searchPiece{{Text: "Oil", Match: true}, {Text: " change", Match: false}}
		if len(item.Passage) != 2 || item.Passage[0] != want[0] || item.Passage[1] != want[1] {
			t.Errorf("task item's passage = %v, want %v", item.Passage, want)
		}
		// The past work of the task is found by the task's name too.
		if got.Interventions.Total != 1 || got.Interventions.Items[0].Name != "Oil change" {
			t.Errorf("interventions = %+v, want the task's one, by its task's name", got.Interventions)
		}
		if got.Equipments.Total != 0 || got.Documents.Total != 0 {
			t.Errorf("equipments %d, documents %d, want none for \"oil\"", got.Equipments.Total, got.Documents.Total)
		}
	})

	t.Run("equipment, by the name of its group", func(t *testing.T) {
		got := search(t, e, nil, "my-space", url.Values{"q": {"winches"}})
		if got.Equipments.Total != 1 || len(got.Equipments.Items) != 1 {
			t.Fatalf("equipments = %+v, want the one equipment", got.Equipments)
		}
		item := got.Equipments.Items[0]
		if item.ID != eq.ID || item.Name != "Engine" {
			t.Errorf("equipment item = %+v, want id %d Engine", item, eq.ID)
		}
		if item.PhotoURL != eqPhotoURL {
			t.Errorf("equipment item's photo = %q, want %q", item.PhotoURL, eqPhotoURL)
		}
		want := []searchPiece{{Text: "Winches", Match: true}}
		if len(item.Passage) != 1 || item.Passage[0] != want[0] {
			t.Errorf("equipment item's passage = %v, want %v (the group's name)", item.Passage, want)
		}
	})

	t.Run("equipment, by its description", func(t *testing.T) {
		got := search(t, e, nil, "my-space", url.Values{"q": {"diesel"}})
		if got.Equipments.Total != 1 || got.Equipments.Items[0].Name != "Engine" {
			t.Errorf("equipments = %+v, want Engine by its description", got.Equipments)
		}
	})

	t.Run("document, by its file name, opened by its url", func(t *testing.T) {
		got := search(t, e, nil, "my-space", url.Values{"q": {"manual"}})
		if got.Documents.Total != 1 || len(got.Documents.Items) != 1 {
			t.Fatalf("documents = %+v, want the one document", got.Documents)
		}
		item := got.Documents.Items[0]
		wantURL := "/api/equipments/" + itoa(eq.ID) + "/files/abc123.pdf"
		if item.URL != wantURL {
			t.Errorf("document item's url = %q, want %q", item.URL, wantURL)
		}
		if item.Name != "Engine manual.pdf" {
			t.Errorf("document item's name = %q, want Engine manual.pdf", item.Name)
		}
		if item.EquipmentID != eq.ID || item.EquipmentName != "Engine" {
			t.Errorf("document item's equipment = %d %q, want %d Engine", item.EquipmentID, item.EquipmentName, eq.ID)
		}
		if item.PhotoURL != eqPhotoURL {
			t.Errorf("document item's photo = %q, want its equipment's %q", item.PhotoURL, eqPhotoURL)
		}
		want := []searchPiece{{Text: "Engine ", Match: false}, {Text: "manual", Match: true}, {Text: ".pdf", Match: false}}
		if len(item.Passage) != 3 || item.Passage[0] != want[0] || item.Passage[1] != want[1] || item.Passage[2] != want[2] {
			t.Errorf("document item's passage = %v, want %v", item.Passage, want)
		}
	})

	t.Run("past work, by its place, with its date and its task's name", func(t *testing.T) {
		got := search(t, e, nil, "my-space", url.Values{"q": {"marina"}})
		if got.Interventions.Total != 1 || len(got.Interventions.Items) != 1 {
			t.Fatalf("interventions = %+v, want the one past work", got.Interventions)
		}
		item := got.Interventions.Items[0]
		if item.Name != "Oil change" || item.Date != daysBefore(200) {
			t.Errorf("past work item = %q %q, want Oil change of %q", item.Name, item.Date, daysBefore(200))
		}
		if item.EquipmentName != "Engine" {
			t.Errorf("past work item's equipment = %q, want Engine", item.EquipmentName)
		}
		want := []searchPiece{{Text: "Marina", Match: true}}
		if len(item.Passage) != 1 || item.Passage[0] != want[0] {
			t.Errorf("past work item's passage = %v, want %v", item.Passage, want)
		}
	})

	t.Run("past work, by the label of a one-off repair, accents ignored", func(t *testing.T) {
		got := search(t, e, nil, "my-space", url.Values{"q": {"helice"}})
		if got.Interventions.Total != 1 || got.Interventions.Items[0].Name != "Hélice repair" {
			t.Fatalf("interventions = %+v, want the one-off repair Hélice repair", got.Interventions)
		}
		item := got.Interventions.Items[0]
		if item.Date != daysBefore(1) {
			t.Errorf("past work item's date = %q, want %q", item.Date, daysBefore(1))
		}
		want := []searchPiece{{Text: "Hélice", Match: true}, {Text: " repair", Match: false}}
		if len(item.Passage) != 2 || item.Passage[0] != want[0] || item.Passage[1] != want[1] {
			t.Errorf("past work item's passage = %v, want %v", item.Passage, want)
		}
	})

	t.Run("past work, by who did it", func(t *testing.T) {
		got := search(t, e, nil, "my-space", url.Values{"q": {"alice"}})
		if got.Interventions.Total != 1 {
			t.Errorf("interventions = %+v, want the one past work by Alice", got.Interventions)
		}
	})

	t.Run("every word must be in the row, in any of its fields", func(t *testing.T) {
		got := search(t, e, nil, "my-space", url.Values{"q": {"oil marina"}})
		if got.Tasks.Total != 0 {
			t.Errorf("tasks = %+v, want none: \"marina\" is in no field of the task", got.Tasks)
		}
		if got.Interventions.Total != 1 {
			t.Errorf("interventions = %+v, want the one past work: oil in its task's name, marina in its place", got.Interventions)
		}
	})
}

// The two 400s of the query, the 400 of a wrong today, and the 404 of a space
// that is not the caller's.
func TestSearchSpace_RefusesBadQueries(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	seedSearchEquipment(t, h, "Engine", "", nil, nil)

	if got := searchError(t, e, nil, "my-space", url.Values{"q": {"a"}}, http.StatusBadRequest); got != "Type at least 2 characters" {
		t.Errorf("q=a: error %q, want %q", got, "Type at least 2 characters")
	}
	if got := searchError(t, e, nil, "my-space", url.Values{}, http.StatusBadRequest); got != "Type at least 2 characters" {
		t.Errorf("no q: error %q, want %q", got, "Type at least 2 characters")
	}
	if got := searchError(t, e, nil, "my-space", url.Values{"q": {" "}}, http.StatusBadRequest); got != "Type at least 2 characters" {
		t.Errorf("q of spaces: error %q, want %q", got, "Type at least 2 characters")
	}
	long := strings.Repeat("a", 101)
	if got := searchError(t, e, nil, "my-space", url.Values{"q": {long}}, http.StatusBadRequest); got != "Type at most 100 characters" {
		t.Errorf("q of 101 characters: error %q, want %q", got, "Type at most 100 characters")
	}
	// Exactly 100 characters is accepted.
	search(t, e, nil, "my-space", url.Values{"q": {strings.Repeat("a", 100)}})
	if got := searchError(t, e, nil, "my-space", url.Values{"q": {"oil"}, "today": {"32/01/2025"}}, http.StatusBadRequest); got != "today must be a YYYY-MM-DD date" {
		t.Errorf("wrong today: error %q, want %q", got, "today must be a YYYY-MM-DD date")
	}
	if got := searchError(t, e, nil, "nowhere", url.Values{"q": {"oil"}}, http.StatusNotFound); got != "Space not found" {
		t.Errorf("unknown space: error %q, want %q", got, "Space not found")
	}
}

// The order of the results: the rows whose name matches first, then tasks by
// urgency, equipments by name, past work and documents by date, newest first.
func TestSearchSpace_OrdersNamesFirstThenTheRest(t *testing.T) {
	e, h, dir := newTestServer(t)
	useTestClock(h)

	commissioned := daysBefore(365)
	eq := seedSearchEquipment(t, h, "Engine", "Diesel", &commissioned, nil)
	seedSearchTask(t, h, eq.ID, "Oil change", "", 6) // overdue
	seedSearchTask(t, h, eq.ID, "Oil check", "", 24) // ok
	seedSearchTask(t, h, eq.ID, "Filter replace", "Use oil filter", 6)

	seedSearchEquipment(t, h, "Beta", "oil filter", nil, nil)
	seedSearchEquipment(t, h, "Alpha", "oil pan", nil, nil)
	seedSearchEquipment(t, h, "Oil pump", "", nil, nil)

	eqID := eq.ID
	label, comments := "Fix", "oil everywhere"
	seedSearchIntervention(t, h, &models.Intervention{
		EquipmentID: &eqID, ExceptionalLabel: &label, Date: daysBefore(1), Comments: &comments,
	})
	seedSearchIntervention(t, h, &models.Intervention{
		EquipmentID: &eqID, ExceptionalLabel: &label, Date: today(), Comments: &comments,
	})

	seedSearchDocument(t, h, dir, eq.ID, "aaa.pdf", "oil manual.pdf", testClock)
	seedSearchDocument(t, h, dir, eq.ID, "bbb.pdf", "old oil guide.pdf", testClock.Add(-time.Hour))

	got := search(t, e, nil, "my-space", url.Values{"q": {"oil"}})

	// Tasks: the two whose name matches first, the overdue one before the ok
	// one; then the one that matches only by its description.
	if want := []string{"Oil change", "Oil check", "Filter replace"}; !slices.Equal(itemNames(got.Tasks.Items), want) {
		t.Errorf("tasks order = %v, want %v", itemNames(got.Tasks.Items), want)
	}
	// Equipments: the one whose name matches, then the others by name.
	if want := []string{"Oil pump", "Alpha", "Beta"}; !slices.Equal(itemNames(got.Equipments.Items), want) {
		t.Errorf("equipments order = %v, want %v", itemNames(got.Equipments.Items), want)
	}
	// Past work: newest first.
	if len(got.Interventions.Items) != 2 || got.Interventions.Items[0].Date != today() || got.Interventions.Items[1].Date != daysBefore(1) {
		t.Errorf("past work order = %v, want today then yesterday", itemNames(got.Interventions.Items))
	}
	// Documents: newest first.
	if len(got.Documents.Items) != 2 || got.Documents.Items[0].Name != "oil manual.pdf" || got.Documents.Items[1].Name != "old oil guide.pdf" {
		t.Errorf("documents order = %v, want oil manual.pdf then old oil guide.pdf", itemNames(got.Documents.Items))
	}
}

// Issue #318, review: a past work whose name matches comes before a newer
// one that matches only by its comment — the name match first, then the
// date, newest first (doc/gui/search.md, "Results").
func TestSearchSpace_OrdersPastWorkNameMatchFirst(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	eq := seedSearchEquipment(t, h, "Engine", "", nil, nil)
	eqID := eq.ID
	older := "Oil filter"
	seedSearchIntervention(t, h, &models.Intervention{EquipmentID: &eqID, ExceptionalLabel: &older, Date: daysBefore(10)})
	label, comments := "Fix", "oil everywhere"
	seedSearchIntervention(t, h, &models.Intervention{EquipmentID: &eqID, ExceptionalLabel: &label, Date: today(), Comments: &comments})

	got := search(t, e, nil, "my-space", url.Values{"q": {"oil"}})
	if len(got.Interventions.Items) != 2 {
		t.Fatalf("past work = %+v, want the two rows", got.Interventions)
	}
	// The older row matches by its name, the newer one only by its comment.
	if want := []string{"Oil filter", "Fix"}; !slices.Equal(itemNames(got.Interventions.Items), want) {
		t.Errorf("past work order = %v, want %v: the name match before the newer row", itemNames(got.Interventions.Items), want)
	}
}

// Issue #318, review: the tasks that match by name are ordered by urgency —
// overdue, then incomplete, then due soon, then ok (doc/data-model.md,
// "Ranking tasks by urgency").
func TestSearchSpace_OrdersTasksByUrgency(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)

	// Overdue: commissioned long ago, a 6-month interval never performed.
	commissioned := daysBefore(400)
	eqOverdue := seedSearchEquipment(t, h, "Engine A", "", &commissioned, nil)
	seedSearchTask(t, h, eqOverdue.ID, "Oil overdue", "", 6)
	// Incomplete: no commissioning date and never performed, so no baseline.
	eqIncomplete := seedSearchEquipment(t, h, "Engine B", "", nil, nil)
	seedSearchTask(t, h, eqIncomplete.ID, "Oil incomplete", "", 6)
	// Due soon: an expiry task whose date is 10 days away.
	eqDueSoon := seedSearchEquipment(t, h, "Engine C", "", nil, nil)
	expiry := testClock.AddDate(0, 0, 10).Format(time.DateOnly)
	task := models.Task{EquipmentID: eqDueSoon.ID, Name: "Oil due soon", Kind: models.KindExpiry, CurrentExpiryDate: &expiry}
	if err := db.CreateTask(h.DB, openSpace(t, h.DB).ID, &task); err != nil {
		t.Fatalf("CreateTask: %v", err)
	}
	// Ok: commissioned recently, a 12-month interval.
	recent := daysBefore(10)
	eqOk := seedSearchEquipment(t, h, "Engine D", "", &recent, nil)
	seedSearchTask(t, h, eqOk.ID, "Oil ok", "", 12)

	got := search(t, e, nil, "my-space", url.Values{"q": {"oil"}})
	if want := []string{"Oil overdue", "Oil incomplete", "Oil due soon", "Oil ok"}; !slices.Equal(itemNames(got.Tasks.Items), want) {
		t.Errorf("tasks order = %v, want %v (overdue, incomplete, due soon, ok)", itemNames(got.Tasks.Items), want)
	}
	for i, status := range []string{"overdue", "incomplete", "due_soon", "ok"} {
		if i < len(got.Tasks.Items) && got.Tasks.Items[i].DueStatus != status {
			t.Errorf("task %q: due_status = %q, want %q", got.Tasks.Items[i].Name, got.Tasks.Items[i].DueStatus, status)
		}
	}
}

// itemNames returns the names of a section's items, for order assertions.
func itemNames(items []searchItem) []string {
	out := make([]string, 0, len(items))
	for _, it := range items {
		out = append(out, it.Name)
	}
	return out
}

// namedSection is one of the four sections of an answer, with its name.
type namedSection struct {
	name    string
	section searchSection
}

// searchSections returns the four sections of an answer, in the spec's order.
func searchSections(got searchResults) []namedSection {
	return []namedSection{
		{"tasks", got.Tasks},
		{"equipments", got.Equipments},
		{"documents", got.Documents},
		{"interventions", got.Interventions},
	}
}

// Issue #318, review: "by name" ignores capitals and accents, as everywhere
// else in the search — anchor, Écoute, Zodiac — not the byte order, which
// puts Zodiac first and Écoute last.
func TestSearchSpace_OrdersEquipmentByNormalizedName(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	for _, name := range []string{"Zodiac", "anchor", "Écoute"} {
		seedSearchEquipment(t, h, name, "boat", nil, nil)
	}

	got := search(t, e, nil, "my-space", url.Values{"q": {"boat"}})

	// All three match by their description, so the name orders them.
	if want := []string{"anchor", "Écoute", "Zodiac"}; !slices.Equal(itemNames(got.Equipments.Items), want) {
		t.Errorf("equipments order = %v, want %v", itemNames(got.Equipments.Items), want)
	}
}

// Each section answers the first 20 of its rows and the total of all of them;
// a section parameter naming one of the four answers all of that section's
// items, the others keeping their limit of 20.
func TestSearchSpace_LimitsSectionsTo20(t *testing.T) {
	e, h, dir := newTestServer(t)
	useTestClock(h)
	eq := seedSearchEquipment(t, h, "Engine", "", nil, nil)
	for i := 1; i <= 25; i++ {
		seedSearchTask(t, h, eq.ID, fmt.Sprintf("Oil change %02d", i), "", 6)
		seedSearchEquipment(t, h, fmt.Sprintf("Oil equipment %02d", i), "", nil, nil)
		seedSearchDocument(t, h, dir, eq.ID, fmt.Sprintf("doc%02d.pdf", i), fmt.Sprintf("oil doc %02d.pdf", i),
			testClock.Add(-time.Duration(i)*time.Hour))
		label, comments := fmt.Sprintf("Fix %02d", i), fmt.Sprintf("oil note %02d", i)
		seedSearchIntervention(t, h, &models.Intervention{EquipmentID: &eq.ID, ExceptionalLabel: &label, Date: daysBefore(i), Comments: &comments})
	}

	// The default answer: each section's total and its first 20.
	got := search(t, e, nil, "my-space", url.Values{"q": {"oil"}})
	for _, s := range searchSections(got) {
		if s.section.Total != 25 || len(s.section.Items) != 20 {
			t.Errorf("%s: total %d, %d items, want total 25 and the first 20", s.name, s.section.Total, len(s.section.Items))
		}
	}

	// Each section named by the parameter answers all of its items; the
	// others keep their limit of 20.
	for _, name := range []string{"tasks", "equipments", "documents", "interventions"} {
		got := search(t, e, nil, "my-space", url.Values{"q": {"oil"}, "section": {name}})
		for _, s := range searchSections(got) {
			want := 20
			if s.name == name {
				want = 25
			}
			if s.section.Total != 25 || len(s.section.Items) != want {
				t.Errorf("section=%s: %s answers total %d, %d items, want total 25 and %d",
					name, s.name, s.section.Total, len(s.section.Items), want)
			}
		}
	}

	// A section name that is not one of the four changes nothing.
	got = search(t, e, nil, "my-space", url.Values{"q": {"oil"}, "section": {"bogus"}})
	for _, s := range searchSections(got) {
		if s.section.Total != 25 || len(s.section.Items) != 20 {
			t.Errorf("section=bogus: %s answers total %d, %d items, want total 25 and 20", s.name, s.section.Total, len(s.section.Items))
		}
	}
}

// A decommissioned equipment and what belongs to it — its tasks, documents
// and past work — are found too, each marked as out of service; its tasks
// are never due.
func TestSearchSpace_FindsDecommissionedMarked(t *testing.T) {
	e, h, dir := newTestServer(t)
	useTestClock(h)
	commissioned, decommissioned := daysBefore(365), daysBefore(1)
	eq := models.Equipment{Name: "Old engine", CommissionedAt: &commissioned, DecommissionedAt: &decommissioned}
	if err := db.CreateEquipment(h.DB, openSpace(t, h.DB), &eq); err != nil {
		t.Fatalf("CreateEquipment: %v", err)
	}
	seedSearchTask(t, h, eq.ID, "Oil old", "", 6)
	seedSearchDocument(t, h, dir, eq.ID, "old.pdf", "old manual.pdf", testClock)
	label, eqID := "Old fix", eq.ID
	seedSearchIntervention(t, h, &models.Intervention{EquipmentID: &eqID, ExceptionalLabel: &label, Date: daysBefore(1)})

	got := search(t, e, nil, "my-space", url.Values{"q": {"old"}})
	wantNames := map[string]string{
		"tasks": "Oil old", "equipments": "Old engine",
		"documents": "old manual.pdf", "interventions": "Old fix",
	}
	for _, s := range searchSections(got) {
		if s.section.Total != 1 || len(s.section.Items) != 1 {
			t.Errorf("%s = %+v, want the one row of the decommissioned equipment", s.name, s.section)
			continue
		}
		item := s.section.Items[0]
		if item.Name != wantNames[s.name] {
			t.Errorf("%s item's name = %q, want %q", s.name, item.Name, wantNames[s.name])
		}
		if item.DecommissionedAt == nil || *item.DecommissionedAt != decommissioned {
			t.Errorf("%s item's decommissioned_at = %v, want %q (out of service)", s.name, item.DecommissionedAt, decommissioned)
		}
	}
	// A decommissioned equipment's task is never due.
	if got.Tasks.Total == 1 && got.Tasks.Items[0].DueStatus != "" {
		t.Errorf("task item's due_status = %q, want none: a decommissioned equipment is never due", got.Tasks.Items[0].DueStatus)
	}
}

// Issue #318, "Done when": a search finds nothing of another space. Bob's
// space holds a row of every kind, each found by its own word; alice's
// searches for those words find nothing in any section, and bob searching
// his own space finds them (accents ignored).
func TestSearchSpace_NothingFromAnotherSpace(t *testing.T) {
	e, h, alice, bob := twoSpaces(t)
	useTestClock(h)
	asCreate(t, e, bob, "/api/spaces/bobs-boat/equipments", map[string]any{"name": "Hélice"})
	eq := asCreate(t, e, bob, "/api/spaces/bobs-boat/equipments", map[string]any{"name": "Engine"})
	eqID := int(eq["id"].(float64))
	asCreate(t, e, bob, "/api/spaces/bobs-boat/tasks", map[string]any{"equipment_id": eqID, "name": "Oil change", "months_interval": 6})
	asCreate(t, e, bob, "/api/spaces/bobs-boat/interventions", map[string]any{
		"equipment_id": eqID, "exceptional_label": "Repair", "date": daysBefore(1), "comments": "oil everywhere",
	})
	rec := uploadMethod(e, bob, http.MethodPost, "/api/equipments/"+itoa(eqID)+"/files", "manual.pdf", []byte("%PDF-1.4 manual"))
	decode[map[string]any](t, rec, http.StatusCreated)

	// Alice's searches find nothing of bob's, in any of the four sections.
	for _, q := range []string{"helice", "oil", "manual"} {
		got := search(t, e, alice, "my-space", url.Values{"q": {q}})
		if got.Tasks.Total != 0 || got.Equipments.Total != 0 || got.Documents.Total != 0 || got.Interventions.Total != 0 {
			t.Errorf("alice's search for %q = %+v, want nothing in any section", q, got)
		}
	}

	// Bob finds his own rows: the equipment by its name, accents ignored, the
	// task and the past work by "oil" (the past work by its comment), the
	// document by its file name.
	got := search(t, e, bob, "bobs-boat", url.Values{"q": {"helice"}})
	if got.Equipments.Total != 1 || got.Equipments.Items[0].Name != "Hélice" {
		t.Errorf("bob's search for helice = %+v, want Hélice", got.Equipments)
	}
	got = search(t, e, bob, "bobs-boat", url.Values{"q": {"oil"}})
	if got.Tasks.Total != 1 || got.Tasks.Items[0].Name != "Oil change" {
		t.Errorf("bob's search for oil: tasks = %+v, want Oil change", got.Tasks)
	}
	if got.Interventions.Total != 1 || got.Interventions.Items[0].Name != "Repair" {
		t.Errorf("bob's search for oil: past work = %+v, want the Repair found by its comment", got.Interventions)
	}
	got = search(t, e, bob, "bobs-boat", url.Values{"q": {"manual"}})
	if got.Documents.Total != 1 || got.Documents.Items[0].Name != "manual.pdf" {
		t.Errorf("bob's search for manual = %+v, want the document", got.Documents)
	}

	if got := searchError(t, e, alice, "bobs-boat", url.Values{"q": {"helice"}}, http.StatusNotFound); got != "Space not found" {
		t.Errorf("alice searching bob's space: error %q, want %q", got, "Space not found")
	}
}

// Issue #318, review: a failed documents read is an error, not a 200 with an
// empty section.
func TestSearchSpace_DocumentsReadFailureIsAnError(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)
	seedSearchEquipment(t, h, "Engine", "", nil, nil)
	// The documents table gone: the read fails, and the search must say so.
	if _, err := h.DB.Exec(`DROP TABLE equipment_files`); err != nil {
		t.Fatalf("DROP TABLE equipment_files: %v", err)
	}

	rec := as(e, nil, http.MethodGet, "/api/spaces/my-space/search?q=oil", nil)
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("got %d (%s), want 500", rec.Code, rec.Body.String())
	}
	if got := errorOf(t, rec); got != "internal error" {
		t.Errorf("error = %q, want %q", got, "internal error")
	}
}

// Issue #318, review: a row whose picture is its equipment's shows the
// equipment's emoji when it has no main photo (doc/gui/photos.md, "Main
// photo"), and a photo whose file is gone from the server is never sent as
// photo_url. A past work's row never shows its equipment's picture: its
// fallback is a check mark.
func TestSearchSpace_RowPictureFallsBackToTheEquipmentIcon(t *testing.T) {
	e, h, dir := newTestServer(t)
	useTestClock(h)

	eq := models.Equipment{Name: "Boat", Icon: "⛵"}
	if err := db.CreateEquipment(h.DB, openSpace(t, h.DB), &eq); err != nil {
		t.Fatalf("CreateEquipment: %v", err)
	}
	seedSearchTask(t, h, eq.ID, "Oil change", "", 6)
	seedSearchDocument(t, h, dir, eq.ID, "abc123.pdf", "boat manual.pdf", testClock)
	label, eqID := "Boat fix", eq.ID
	seedSearchIntervention(t, h, &models.Intervention{EquipmentID: &eqID, ExceptionalLabel: &label, Date: daysBefore(1)})

	picture := func(q string, section func(searchResults) searchSection) searchItem {
		t.Helper()
		got := search(t, e, nil, "my-space", url.Values{"q": {q}})
		items := section(got).Items
		if len(items) != 1 {
			t.Fatalf("q=%q: %d items, want 1", q, len(items))
		}
		return items[0]
	}

	// No photo anywhere: the equipment's emoji stands in on its own row, on
	// its task's and on its document's; past work shows no picture of the
	// equipment's.
	if item := picture("boat", func(r searchResults) searchSection { return r.Equipments }); item.PhotoURL != "" || item.Icon != "⛵" {
		t.Errorf("equipment item: photo_url %q, icon %q, want none and ⛵", item.PhotoURL, item.Icon)
	}
	if item := picture("oil", func(r searchResults) searchSection { return r.Tasks }); item.PhotoURL != "" || item.Icon != "⛵" {
		t.Errorf("task item: photo_url %q, icon %q, want none and ⛵", item.PhotoURL, item.Icon)
	}
	if item := picture("manual", func(r searchResults) searchSection { return r.Documents }); item.PhotoURL != "" || item.Icon != "⛵" {
		t.Errorf("document item: photo_url %q, icon %q, want none and ⛵", item.PhotoURL, item.Icon)
	}
	if item := picture("fix", func(r searchResults) searchSection { return r.Interventions }); item.PhotoURL != "" || item.Icon != "" {
		t.Errorf("past work item: photo_url %q, icon %q, want neither (a check mark)", item.PhotoURL, item.Icon)
	}

	// The equipment's photo: the rows that fall back to it show it.
	rec := uploadMethod(e, nil, http.MethodPut, "/api/equipments/"+itoa(eq.ID)+"/photo", "e.png", pngBytes)
	photo := decode[map[string]any](t, rec, http.StatusOK)
	photoName := photo["name"].(string)
	photoURL := "/api/equipments/" + itoa(eq.ID) + "/photo/" + photoName
	if item := picture("boat", func(r searchResults) searchSection { return r.Equipments }); item.PhotoURL != photoURL || item.Icon != "" {
		t.Errorf("equipment item with photo: photo_url %q, icon %q, want %q and none", item.PhotoURL, item.Icon, photoURL)
	}
	if item := picture("oil", func(r searchResults) searchSection { return r.Tasks }); item.PhotoURL != photoURL || item.Icon != "" {
		t.Errorf("task item with equipment photo: photo_url %q, icon %q, want %q and none", item.PhotoURL, item.Icon, photoURL)
	}
	if item := picture("manual", func(r searchResults) searchSection { return r.Documents }); item.PhotoURL != photoURL || item.Icon != "" {
		t.Errorf("document item with equipment photo: photo_url %q, icon %q, want %q and none", item.PhotoURL, item.Icon, photoURL)
	}
	if item := picture("fix", func(r searchResults) searchSection { return r.Interventions }); item.PhotoURL != "" {
		t.Errorf("past work item with equipment photo: photo_url %q, want none (a check mark)", item.PhotoURL)
	}

	// The photo's file gone from the server: not sent as photo_url, the
	// emoji stands in again.
	removeFromDisk(t, filepath.Join(dir, "files", "equipments", itoa(eq.ID), "photo", photoName))
	if item := picture("boat", func(r searchResults) searchSection { return r.Equipments }); item.PhotoURL != "" || item.Icon != "⛵" {
		t.Errorf("equipment item, photo file gone: photo_url %q, icon %q, want none and ⛵", item.PhotoURL, item.Icon)
	}
	if item := picture("oil", func(r searchResults) searchSection { return r.Tasks }); item.PhotoURL != "" || item.Icon != "⛵" {
		t.Errorf("task item, photo file gone: photo_url %q, icon %q, want none and ⛵", item.PhotoURL, item.Icon)
	}
}

// Issue #318, review: a task's row shows its own first photo before its
// equipment's, and a past work's row shows its own first photo, where it
// would otherwise show a check mark (doc/gui/photos.md).
func TestSearchSpace_RowPictureIsItsOwnPhoto(t *testing.T) {
	e, h, _ := newTestServer(t)
	useTestClock(h)

	eq := models.Equipment{Name: "Boat", Icon: "⛵"}
	if err := db.CreateEquipment(h.DB, openSpace(t, h.DB), &eq); err != nil {
		t.Fatalf("CreateEquipment: %v", err)
	}
	// The equipment's own photo: what its rows fall back to.
	rec := uploadMethod(e, nil, http.MethodPut, "/api/equipments/"+itoa(eq.ID)+"/photo", "e.png", pngBytes)
	decode[map[string]any](t, rec, http.StatusOK)

	task := seedSearchTask(t, h, eq.ID, "Oil change", "", 6)
	rec = uploadTaskPhoto(t, e, task.ID, "t.png", pngBytes)
	taskPhoto := decode[map[string]any](t, rec, http.StatusCreated)["name"].(string)

	label, eqID := "Boat fix", eq.ID
	inv := seedSearchIntervention(t, h, &models.Intervention{EquipmentID: &eqID, ExceptionalLabel: &label, Date: daysBefore(1)})
	rec = uploadPhoto(t, e, inv.ID, "i.png", pngBytes)
	invPhoto := decode[map[string]any](t, rec, http.StatusCreated)["name"].(string)

	// The task's own photo beats its equipment's.
	got := search(t, e, nil, "my-space", url.Values{"q": {"oil"}})
	if len(got.Tasks.Items) != 1 {
		t.Fatalf("tasks = %+v, want the one task", got.Tasks)
	}
	item := got.Tasks.Items[0]
	wantURL := "/api/tasks/" + itoa(task.ID) + "/files/" + taskPhoto
	if item.PhotoURL != wantURL || item.Icon != "" {
		t.Errorf("task item: photo_url %q, icon %q, want its own %q and no icon", item.PhotoURL, item.Icon, wantURL)
	}

	// The past work's own photo.
	got = search(t, e, nil, "my-space", url.Values{"q": {"fix"}})
	if len(got.Interventions.Items) != 1 {
		t.Fatalf("past work = %+v, want the one row", got.Interventions)
	}
	item = got.Interventions.Items[0]
	wantURL = "/api/interventions/" + itoa(inv.ID) + "/files/" + invPhoto
	if item.PhotoURL != wantURL {
		t.Errorf("past work item: photo_url %q, want its own %q", item.PhotoURL, wantURL)
	}
}

// Issue #318, review: a document item carries what opening it as from its
// equipment needs (doc/gui/photos.md, "Documents"): its mime type, and
// whether its file is gone from the server.
func TestSearchSpace_DocumentItemCarriesItsTypeAndMissing(t *testing.T) {
	e, h, dir := newTestServer(t)
	useTestClock(h)
	eq := seedSearchEquipment(t, h, "Engine", "", nil, nil)
	seedSearchDocument(t, h, dir, eq.ID, "abc123.pdf", "Engine manual.pdf", testClock)

	got := search(t, e, nil, "my-space", url.Values{"q": {"manual"}})
	if got.Documents.Total != 1 || len(got.Documents.Items) != 1 {
		t.Fatalf("documents = %+v, want the one document", got.Documents)
	}
	item := got.Documents.Items[0]
	if item.MimeType != "application/pdf" {
		t.Errorf("document item's mime_type = %q, want application/pdf", item.MimeType)
	}
	if item.FileMissing {
		t.Errorf("document item's file_missing = true, want false")
	}

	// The file gone from the server: the item says so, and does not open.
	removeFromDisk(t, filepath.Join(dir, "files", "equipments", itoa(eq.ID), "files", "abc123.pdf"))
	got = search(t, e, nil, "my-space", url.Values{"q": {"manual"}})
	if len(got.Documents.Items) != 1 || !got.Documents.Items[0].FileMissing {
		t.Errorf("documents = %+v, want the one document marked file_missing", got.Documents)
	}
}
