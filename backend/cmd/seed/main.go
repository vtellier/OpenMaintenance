// Command seed populates a running OpenMaintenance instance with a realistic
// demo dataset via the public REST API.
//
// It is intentionally API-driven (not raw SQL) so it stays decoupled from the
// SQLite schema and keeps working across migrations. All dates are computed
// relative to "now" at run time, so the Dashboard always shows a meaningful
// spread of Overdue / Incomplete / Due-soon / OK statuses no matter when you run it.
//
//	go run ./cmd/seed            # against http://localhost:3001
//	OM_BASE_URL=… go run ./cmd/seed
//
// The backend must already be running, on an empty database. When the
// database already holds an equipment or a group, the seeder creates nothing
// and exits with an error; wipe the database first, then seed.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"mime/multipart"
	"net/http"
	"os"
	"time"
)

func main() {
	log.SetFlags(0)
	baseURL := envOr("OM_BASE_URL", "http://localhost:3001")
	// The timeout makes the seeder fail loudly and fast instead of hanging
	// indefinitely if the backend stalls mid-request.
	client := &http.Client{Timeout: 10 * time.Second}
	if err := waitHealthy(client, baseURL); err != nil {
		log.Fatalf("seed: backend not reachable at %s: %v\n  → start it first (see the run-openmaintenance skill)", baseURL, err)
	}
	if err := run(baseURL, client, os.Stdout); err != nil {
		log.Fatalf("seed: %v", err)
	}
}

// seeder posts the demo dataset. The first failed request is kept in err and
// every later request is skipped, so run stops creating at the first failure.
type seeder struct {
	baseURL string
	client  *http.Client
	out     io.Writer
	err     error
	// prefix is the first space's address, /api/spaces/<slug>, which every
	// route that lists or creates rows takes (doc/spaces.md).
	prefix string
}

// run seeds the instance at baseURL with the demo dataset, printing progress
// to out.
func run(baseURL string, client *http.Client, out io.Writer) error {
	s := &seeder{baseURL: baseURL, client: client, out: out}
	if err := s.requireEmpty(); err != nil {
		return err
	}
	createGroup, createEquipment, createTask, createIntervention := s.createGroup, s.createEquipment, s.createTask, s.createIntervention

	now := time.Now()
	monthsAgo := func(n int) time.Time { return now.AddDate(0, -n, 0) }
	daysAgo := func(n int) time.Time { return now.AddDate(0, 0, -n) }

	// ── Equipment 1: boat engine — hour-tracked ──────────────────────────────
	// Current meter 512 h, commissioned 3 years ago.
	engine := createEquipment(map[string]any{
		"name":            "Yanmar 4JH45 — Main Engine",
		"description":     "45 hp diesel inboard. Primary propulsion.",
		"icon":            "⚓",
		"tracks_hours":    true,
		"hours":           512,
		"commissioned_at": monthsAgo(36).Format("2006-01-02"),
	})

	// OVERDUE by hours: last service at 380 h, 132 h ago vs a 100 h interval.
	oil := createTask(map[string]any{
		"equipment_id":    engine,
		"name":            "Engine oil & filter change",
		"description":     "Drain oil, replace oil and fuel filters.",
		"hours_interval":  100,
		"months_interval": 12,
	})
	createIntervention(map[string]any{"task_id": oil, "date": plainDate(monthsAgo(26)), "location": "Home marina", "performed_by": "Owner", "comments": "Routine seasonal change.", "hours_at": 180})
	createIntervention(map[string]any{"task_id": oil, "date": plainDate(monthsAgo(15)), "location": "Home marina", "performed_by": "Owner", "hours_at": 290})
	createIntervention(map[string]any{"task_id": oil, "date": plainDate(monthsAgo(8)), "location": "Boatyard", "performed_by": "MarineTech SARL", "comments": "Oil + filters + belt inspection.", "hours_at": 380})

	// OK: last impeller at 400 h, 112 h into a 250 h interval.
	impeller := createTask(map[string]any{
		"equipment_id":   engine,
		"name":           "Raw-water pump impeller",
		"description":    "Inspect and replace cooling-water impeller.",
		"hours_interval": 250,
	})
	createIntervention(map[string]any{"task_id": impeller, "date": plainDate(monthsAgo(18)), "location": "Boatyard", "performed_by": "MarineTech SARL", "hours_at": 150})
	createIntervention(map[string]any{"task_id": impeller, "date": plainDate(monthsAgo(4)), "location": "Home marina", "performed_by": "Owner", "comments": "Slight wear on two vanes.", "hours_at": 400})

	// DUE SOON: 23 months into a 24-month interval (time-based task).
	coolant := createTask(map[string]any{
		"equipment_id":    engine,
		"name":            "Coolant flush & replace",
		"description":     "Flush freshwater circuit, refill with coolant.",
		"months_interval": 24,
	})
	createIntervention(map[string]any{"task_id": coolant, "date": plainDate(monthsAgo(23)), "location": "Boatyard", "performed_by": "MarineTech SARL", "hours_at": 60})

	// Exceptional (unplanned) intervention — no task, no due-date side effect.
	createIntervention(map[string]any{
		"equipment_id":      engine,
		"exceptional_label": "Replaced corroded battery terminal",
		"date":              plainDate(daysAgo(40)),
		"location":          "Home marina",
		"performed_by":      "Owner",
		"comments":          "Found green corrosion during pre-trip check; cleaned and replaced lug.",
		"hours_at":          500,
	})

	// ── Equipment 2: family car — time-based only ────────────────────────────
	car := createEquipment(map[string]any{
		"name":            "VW Golf — Family Car",
		"description":     "2019 1.5 TSI. Daily driver.",
		"icon":            "🚗",
		"commissioned_at": monthsAgo(60).Format("2006-01-02"),
	})

	// OVERDUE: last oil change 13 months ago vs a 12-month interval.
	carOil := createTask(map[string]any{"equipment_id": car, "name": "Engine oil change", "description": "Oil and filter service.", "months_interval": 12})
	createIntervention(map[string]any{"task_id": carOil, "date": plainDate(monthsAgo(25)), "location": "Garage Dupont", "performed_by": "Garage Dupont"})
	createIntervention(map[string]any{"task_id": carOil, "date": plainDate(monthsAgo(13)), "location": "Garage Dupont", "performed_by": "Garage Dupont", "comments": "Used 5W-30 long-life."})
	// Set aside (#327): overdue, but waiting for a part, so it stands under
	// "Can't do yet".
	s.setAside(carOil, map[string]any{"reason": "part", "note": "Oil filter on order"})

	// OK: tire rotation 2 months into a 6-month interval.
	tires := createTask(map[string]any{"equipment_id": car, "name": "Tire rotation", "months_interval": 6})
	createIntervention(map[string]any{"task_id": tires, "date": plainDate(monthsAgo(2)), "location": "Garage Dupont", "performed_by": "Garage Dupont"})

	// DUE SOON: inspection 23 months into a 24-month interval.
	mot := createTask(map[string]any{"equipment_id": car, "name": "Technical inspection", "description": "Mandatory periodic vehicle inspection.", "months_interval": 24})
	createIntervention(map[string]any{"task_id": mot, "date": plainDate(monthsAgo(23)), "location": "Inspection centre", "performed_by": "Autosur", "comments": "Passed, no remarks."})

	// ── Equipment 3: home heating boiler — time-based only ───────────────────
	boiler := createEquipment(map[string]any{
		"name":            "Gas Boiler — Home Heating",
		"description":     "Condensing gas boiler, 24 kW.",
		"icon":            "🔥",
		"commissioned_at": monthsAgo(96).Format("2006-01-02"),
	})

	// OK: annual service done 5 months ago.
	service := createTask(map[string]any{"equipment_id": boiler, "name": "Annual boiler service", "description": "Mandatory yearly maintenance and safety check.", "months_interval": 12})
	createIntervention(map[string]any{"task_id": service, "date": plainDate(monthsAgo(5)), "location": "Home", "performed_by": "ChauffageSud", "comments": "Combustion within spec."})

	// DUE SOON: chimney sweep ~11 months into a 12-month interval.
	chimney := createTask(map[string]any{"equipment_id": boiler, "name": "Chimney / flue sweep", "months_interval": 12})
	createIntervention(map[string]any{"task_id": chimney, "date": plainDate(daysAgo(341)), "location": "Home", "performed_by": "Ramonage Express"})

	// A group (#112): two winches, one overdue, so the section header shows
	// Overdue even when collapsed.
	winches := createGroup(map[string]any{"name": "Winches", "icon": "⚙️"})
	for _, w := range []struct {
		name    string
		doneAgo int // months since the last service
	}{{"Port winch", 14}, {"Starboard winch", 4}} {
		winch := createEquipment(map[string]any{"name": w.name, "icon": "🪢", "group_id": winches})
		grease := createTask(map[string]any{"equipment_id": winch, "name": "Strip, clean and grease", "months_interval": 12})
		createIntervention(map[string]any{"task_id": grease, "date": plainDate(monthsAgo(w.doneAgo)), "location": "Home marina", "performed_by": "Owner"})
		if w.name == "Port winch" {
			s.setPhoto(winch, winchPhoto)
		}
	}

	// A decommissioned equipment (#113): sold two months ago, kept for its
	// history. Its gearbox oil would be overdue, but its tasks are never due:
	// it is not on the Dashboard nor in the hour-meter banner, and the
	// Equipments list shows it only with "Show decommissioned".
	outboard := createEquipment(map[string]any{
		"name":              "Tohatsu 3.5 — Old outboard",
		"description":       "Tender outboard, sold.",
		"icon":              "🛶",
		"tracks_hours":      true,
		"hours":             230,
		"commissioned_at":   monthsAgo(60).Format("2006-01-02"),
		"decommissioned_at": monthsAgo(2).Format("2006-01-02"),
	})
	gearbox := createTask(map[string]any{"equipment_id": outboard, "name": "Gearbox oil change", "hours_interval": 50, "months_interval": 12})
	createIntervention(map[string]any{"task_id": gearbox, "date": plainDate(monthsAgo(20)), "hours_at": 150, "location": "Home marina", "performed_by": "Owner"})

	// An incomplete equipment (#103): just added, with no reading, no
	// commissioning date and no expiry date yet. Each task says what it lacks.
	tender := createEquipment(map[string]any{
		"name":         "Honda BF6 — Tender",
		"description":  "Second-hand tender outboard, details to fill in.",
		"icon":         "🚤",
		"tracks_hours": true,
	})
	createTask(map[string]any{"equipment_id": tender, "name": "Gearbox oil change", "hours_interval": 100, "months_interval": 12})
	createTask(map[string]any{"equipment_id": tender, "name": "Replace CO2 cartridge", "kind": "expiry"})

	if s.err != nil {
		return s.err
	}
	fmt.Fprintf(out, "\n✓ Seed complete — 1 group, 7 equipments (1 decommissioned, 1 incomplete), 13 tasks (1 set aside), 16 interventions, 1 photo.\n  Open %s to see Overdue / Incomplete / Due-soon / OK statuses.\n", baseURL)
	return nil
}

// ── HTTP helpers ─────────────────────────────────────────────────────────────

// requireEmpty fails unless the instance holds no equipment and no group.
// Tasks and interventions always belong to an equipment, so these two lists
// cover all user data. A second run would otherwise duplicate the equipments,
// then stop on the existing group's name (issue #140).
func (s *seeder) requireEmpty() error {
	if err := s.findSpace(); err != nil {
		return err
	}
	equipments, err := s.count(s.prefix + "/equipments")
	if err != nil {
		return err
	}
	groups, err := s.count(s.prefix + "/groups")
	if err != nil {
		return err
	}
	if equipments == 0 && groups == 0 {
		return nil
	}
	return fmt.Errorf("the database already holds data (%s, %s); seed only runs on an empty database.\n"+
		"  Wipe it first: stop the backend, delete its database file (database.path in config.yaml,\n"+
		"  ./maintenance.db by default), start it again, then seed. Or delete every equipment and group.",
		plural(equipments, "equipment"), plural(groups, "group"))
}

// findSpace sets prefix to the first space GET /api/spaces lists: the one of an
// open instance, which is where the seeder works.
func (s *seeder) findSpace() error {
	resp, err := s.client.Get(s.baseURL + "/api/spaces")
	if err != nil {
		return fmt.Errorf("GET /api/spaces: %w", err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		return fmt.Errorf("read /api/spaces response: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("GET /api/spaces → %d: %s", resp.StatusCode, data)
	}
	var list []struct {
		Slug string `json:"slug"`
	}
	if err := json.Unmarshal(data, &list); err != nil {
		return fmt.Errorf("decode /api/spaces response: %w\n  body: %s", err, data)
	}
	if len(list) == 0 {
		return fmt.Errorf("the instance has no space to seed")
	}
	s.prefix = "/api/spaces/" + list[0].Slug
	return nil
}

// count returns the length of the JSON array served at path.
func (s *seeder) count(path string) (int, error) {
	resp, err := s.client.Get(s.baseURL + path)
	if err != nil {
		return 0, fmt.Errorf("GET %s: %w", path, err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		return 0, fmt.Errorf("read %s response: %w", path, err)
	}
	if resp.StatusCode != http.StatusOK {
		return 0, fmt.Errorf("GET %s → %d: %s", path, resp.StatusCode, data)
	}
	var items []json.RawMessage
	if err := json.Unmarshal(data, &items); err != nil {
		return 0, fmt.Errorf("decode %s response: %w\n  body: %s", path, err, data)
	}
	return len(items), nil
}

func plural(n int, noun string) string {
	if n == 1 {
		return "1 " + noun
	}
	return fmt.Sprintf("%d %ss", n, noun)
}

func (s *seeder) createGroup(body map[string]any) int {
	id := s.post(s.prefix+"/groups", body)
	s.logf("  group #%d  %v\n", id, body["name"])
	return id
}

func (s *seeder) createEquipment(body map[string]any) int {
	id := s.post(s.prefix+"/equipments", body)
	s.logf("  equipment #%d  %v\n", id, body["name"])
	return id
}

func (s *seeder) createTask(body map[string]any) int {
	id := s.post(s.prefix+"/tasks", body)
	s.logf("    task #%d  %v\n", id, body["name"])
	return id
}

func (s *seeder) createIntervention(body map[string]any) int {
	id := s.post(s.prefix+"/interventions", body)
	label := body["exceptional_label"]
	if label == nil {
		label = body["date"]
	}
	s.logf("      intervention #%d  %v\n", id, label)
	return id
}

// setAside sets a task aside. Like post, it does nothing after a failure.
func (s *seeder) setAside(taskID int, body map[string]any) {
	if s.err != nil {
		return
	}
	payload, err := json.Marshal(body)
	if err != nil {
		s.err = err
		return
	}
	s.put(fmt.Sprintf("/api/tasks/%d/set-aside", taskID), "application/json", payload)
	s.logf("      set aside: %v\n", body["note"])
}

// setPhoto uploads the equipment's photo, drawn by draw.
func (s *seeder) setPhoto(equipmentID int, draw func() ([]byte, error)) {
	if s.err != nil {
		return
	}
	photo, err := draw()
	if err != nil {
		s.err = err
		return
	}
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	part, err := form.CreateFormFile("file", "winch.jpg")
	if err == nil {
		_, err = part.Write(photo)
	}
	if err == nil {
		err = form.Close()
	}
	if err != nil {
		s.err = err
		return
	}
	s.put(fmt.Sprintf("/api/equipments/%d/photo", equipmentID), form.FormDataContentType(), body.Bytes())
	s.logf("      photo\n")
}

// put sends a PUT and keeps the failure, as post does.
func (s *seeder) put(path, contentType string, body []byte) {
	req, err := http.NewRequest(http.MethodPut, s.baseURL+path, bytes.NewReader(body))
	if err != nil {
		s.err = err
		return
	}
	req.Header.Set("Content-Type", contentType)
	resp, err := s.client.Do(req)
	if err != nil {
		s.err = fmt.Errorf("PUT %s: %w", path, err)
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		data, _ := io.ReadAll(resp.Body)
		s.err = fmt.Errorf("PUT %s → %d: %s", path, resp.StatusCode, data)
	}
}

// logf prints a progress line, unless an earlier request failed.
func (s *seeder) logf(format string, args ...any) {
	if s.err == nil {
		fmt.Fprintf(s.out, format, args...)
	}
}

// post sends a JSON POST and returns the created object's integer id. On a
// failure it keeps the error and returns 0; once an error is kept, later calls
// send nothing.
func (s *seeder) post(path string, body map[string]any) int {
	if s.err != nil {
		return 0
	}
	id, err := s.doPost(path, body)
	if err != nil {
		s.err = err
		return 0
	}
	return id
}

func (s *seeder) doPost(path string, body map[string]any) (int, error) {
	payload, err := json.Marshal(body)
	if err != nil {
		return 0, fmt.Errorf("marshal %s: %w", path, err)
	}
	resp, err := s.client.Post(s.baseURL+path, "application/json", bytes.NewReader(payload))
	if err != nil {
		return 0, fmt.Errorf("POST %s: %w", path, err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		return 0, fmt.Errorf("read %s response: %w", path, err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return 0, fmt.Errorf("POST %s → %d: %s\n  payload: %s", path, resp.StatusCode, data, payload)
	}
	var out struct {
		ID int `json:"id"`
	}
	if err := json.Unmarshal(data, &out); err != nil {
		return 0, fmt.Errorf("decode %s response: %w\n  body: %s", path, err, data)
	}
	if out.ID == 0 {
		return 0, fmt.Errorf("%s response has no id\n  body: %s", path, data)
	}
	return out.ID, nil
}

func waitHealthy(client *http.Client, baseURL string) error {
	var lastErr error
	for i := 0; i < 20; i++ { // up to ~6 s; the backend is expected to be running already
		resp, err := client.Get(baseURL + "/api/version")
		if err == nil {
			resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				return nil
			}
			lastErr = fmt.Errorf("status %d", resp.StatusCode)
		} else {
			lastErr = err
		}
		time.Sleep(300 * time.Millisecond)
	}
	return lastErr
}

// plainDate is t's calendar date, YYYY-MM-DD, as the API takes it.
func plainDate(t time.Time) string { return t.Format(time.DateOnly) }

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}
