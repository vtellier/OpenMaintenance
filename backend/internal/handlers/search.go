package handlers

import (
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/attachments"
	dbpackage "github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/logic"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// The limits of a search query and of a section's answer (doc/gui/search.md,
// "What it searches", "Results").
const (
	searchMinQuery     = 2
	searchMaxQuery     = 100
	searchSectionLimit = 20
)

var (
	errSearchTooShort = apierror.New(generated.ErrorCodeSearchTooShort,
		fmt.Sprintf("Type at least %d characters", searchMinQuery), apierror.Params{"min": searchMinQuery})
	errSearchTooLong = apierror.New(generated.ErrorCodeSearchTooLong,
		fmt.Sprintf("Type at most %d characters", searchMaxQuery), apierror.Params{"max": searchMaxQuery})
)

// SearchSpace answers GET /api/spaces/{slug}/search: the rows of the space
// that match the words, in four sections, each with its passage, its order
// and its limit (doc/gui/search.md). The server reads the space's texts and
// compares them in Go, without capitals or accents: a space holds hundreds of
// rows, not millions, and there is no index to keep up to date.
func (h *Handler) SearchSpace(ctx echo.Context, slug string, params generated.SearchSpaceParams) error {
	today, err := h.clientToday(params.Today)
	if err != nil {
		return answerInvalidTask(ctx, err)
	}
	space, ok, err := h.pathSpace(ctx, slug)
	if !ok {
		return err
	}
	// An absent q reads as empty: it is shorter than 2 characters.
	q := ""
	if params.Q != nil {
		q = strings.TrimSpace(*params.Q)
	}
	switch n := utf8.RuneCountInString(q); {
	case n < searchMinQuery:
		return refuse(ctx, http.StatusBadRequest, errSearchTooShort)
	case n > searchMaxQuery:
		return refuse(ctx, http.StatusBadRequest, errSearchTooLong)
	}

	// The section the parameter asks without the limit of 20; any other value
	// changes nothing.
	unlimited := ""
	if params.Section != nil {
		switch *params.Section {
		case generated.Tasks, generated.Equipments, generated.Documents, generated.Interventions:
			unlimited = string(*params.Section)
		}
	}

	tasks, err := dbpackage.ListTasks(h.DB, space.ID)
	if err != nil {
		return err
	}
	equipments, err := dbpackage.ListEquipments(h.DB, space.ID)
	if err != nil {
		return err
	}
	groups, err := dbpackage.ListGroups(h.DB, space.ID)
	if err != nil {
		return err
	}
	interventions, err := dbpackage.ListInterventions(h.DB, space.ID)
	if err != nil {
		return err
	}

	// The names and the pictures the rows show, each read in one query for
	// the whole space.
	groupName := make(map[int]string, len(groups))
	for _, g := range groups {
		groupName[g.ID] = g.Name
	}
	equipmentByID := make(map[int]*models.Equipment, len(equipments))
	for i := range equipments {
		equipmentByID[equipments[i].ID] = &equipments[i]
	}
	taskByID := make(map[int]*models.Task, len(tasks))
	for i := range tasks {
		taskByID[tasks[i].ID] = &tasks[i]
	}
	h.attachEquipmentPhotos(equipments)
	h.attachTaskPhotos(space.ID, tasks)
	h.attachInterventionPhotos(space.ID, interventions)

	documents, err := h.searchDocuments(q, equipments, equipmentByID, unlimited == string(generated.Documents))
	if err != nil {
		return err
	}

	return ctx.JSON(http.StatusOK, models.SearchResults{
		Tasks:         h.searchTasks(q, today, tasks, equipmentByID, unlimited == string(generated.Tasks)),
		Equipments:    h.searchEquipments(q, equipments, groupName, unlimited == string(generated.Equipments)),
		Documents:     documents,
		Interventions: h.searchInterventions(q, interventions, taskByID, equipmentByID, unlimited == string(generated.Interventions)),
	})
}

// searchSection answers one section of a search: the total of its matching
// rows and the first of them, all of them when the section parameter names
// the section (doc/gui/search.md, "API").
func searchSection(items []models.SearchItem, unlimited bool) models.SearchSection {
	s := models.SearchSection{Total: len(items), Items: items}
	if !unlimited && len(s.Items) > searchSectionLimit {
		s.Items = s.Items[:searchSectionLimit]
	}
	return s
}

// searchTasks matches the tasks by their name and description, and answers
// their section: the rows whose name matches first, then by urgency
// (doc/gui/search.md, "Results").
func (h *Handler) searchTasks(q string, today time.Time, tasks []models.Task, equipmentByID map[int]*models.Equipment, unlimited bool) models.SearchSection {
	type ranked struct {
		task      *models.Task
		nameMatch bool
	}
	var matched []ranked
	for i := range tasks {
		m, nameMatch := logic.Match(q, tasks[i].Name, tasks[i].Description)
		if !m {
			continue
		}
		// The due fields the row shows, and the order among the tasks.
		h.enrichTask(&tasks[i], today)
		matched = append(matched, ranked{&tasks[i], nameMatch})
	}
	sort.SliceStable(matched, func(i, j int) bool {
		a, b := matched[i], matched[j]
		if a.nameMatch != b.nameMatch {
			return a.nameMatch
		}
		return logic.CompareTaskUrgency(*a.task, *b.task) < 0
	})
	items := make([]models.SearchItem, 0, len(matched))
	for _, r := range matched {
		t := r.task
		item := models.SearchItem{
			ID:           t.ID,
			Name:         t.Name,
			PhotoURL:     t.PhotoURL,
			DueStatus:    t.DueStatus,
			Missing:      t.Missing,
			NextDueDate:  t.NextDueDate,
			NextDueHours: t.NextDueHours,
			DueTrigger:   t.DueTrigger,
			DueInDays:    t.DueInDays,
			DueInHours:   t.DueInHours,
			Urgency:      t.Urgency,
			Passage:      logic.Passage(q, t.Name, t.Description),
		}
		if eq := equipmentByID[t.EquipmentID]; eq != nil {
			enrichItemFromEquipment(&item, eq)
			// A task's picture is its first photo, or its equipment's.
			if item.PhotoURL == "" {
				pictureOfEquipment(&item, eq)
			}
		}
		items = append(items, item)
	}
	return searchSection(items, unlimited)
}

// searchEquipments matches the equipments by their name, description and
// group's name, and answers their section: the rows whose name matches first,
// then by name (doc/gui/search.md, "Results").
func (h *Handler) searchEquipments(q string, equipments []models.Equipment, groupName map[int]string, unlimited bool) models.SearchSection {
	type ranked struct {
		equipment *models.Equipment
		group     string
		nameMatch bool
	}
	var matched []ranked
	for i := range equipments {
		eq := &equipments[i]
		group := groupNameOf(eq, groupName)
		m, nameMatch := logic.Match(q, eq.Name, eq.Description, group)
		if m {
			matched = append(matched, ranked{eq, group, nameMatch})
		}
	}
	sort.SliceStable(matched, func(i, j int) bool {
		a, b := matched[i], matched[j]
		if a.nameMatch != b.nameMatch {
			return a.nameMatch
		}
		// By name, capitals and accents ignored as everywhere else, the raw
		// name breaking a tie, then the id.
		if na, nb := logic.Normalize(a.equipment.Name), logic.Normalize(b.equipment.Name); na != nb {
			return na < nb
		}
		if a.equipment.Name != b.equipment.Name {
			return a.equipment.Name < b.equipment.Name
		}
		return a.equipment.ID < b.equipment.ID
	})
	items := make([]models.SearchItem, 0, len(matched))
	for _, r := range matched {
		eq := r.equipment
		item := models.SearchItem{
			ID:      eq.ID,
			Name:    eq.Name,
			Passage: logic.Passage(q, eq.Name, eq.Description, r.group),
		}
		pictureOfEquipment(&item, eq)
		if eq.IsDecommissioned() {
			item.DecommissionedAt = eq.DecommissionedAt
		}
		items = append(items, item)
	}
	return searchSection(items, unlimited)
}

// searchDocuments matches the documents of the space's equipments by their
// file name, and answers their section: the rows whose name matches first,
// then by date, newest first (doc/gui/search.md, "Results"). A failed read
// is the search's error, not an empty section.
func (h *Handler) searchDocuments(q string, equipments []models.Equipment, equipmentByID map[int]*models.Equipment, unlimited bool) (models.SearchSection, error) {
	ids := make([]int, 0, len(equipments))
	for _, eq := range equipments {
		ids = append(ids, eq.ID)
	}
	docs, err := h.attachments().ListByOwners(attachments.Document, ids)
	if err != nil {
		return models.SearchSection{}, err
	}
	type ranked struct {
		doc       attachments.OwnedAttachment
		nameMatch bool
	}
	var matched []ranked
	for _, d := range docs {
		m, nameMatch := logic.Match(q, d.OriginalName)
		if m {
			matched = append(matched, ranked{d, nameMatch})
		}
	}
	sort.SliceStable(matched, func(i, j int) bool {
		a, b := matched[i], matched[j]
		if a.nameMatch != b.nameMatch {
			return a.nameMatch
		}
		if !a.doc.UploadedAt.Equal(b.doc.UploadedAt) {
			return a.doc.UploadedAt.After(b.doc.UploadedAt)
		}
		if a.doc.OriginalName != b.doc.OriginalName {
			return a.doc.OriginalName < b.doc.OriginalName
		}
		return a.doc.Name < b.doc.Name
	})
	items := make([]models.SearchItem, 0, len(matched))
	for _, r := range matched {
		d := r.doc
		item := models.SearchItem{
			URL:         documentsURL(d.OwnerID) + d.Name,
			Name:        d.OriginalName,
			MimeType:    d.MimeType,
			FileMissing: d.Missing,
			Passage:     logic.Passage(q, d.OriginalName),
		}
		if eq := equipmentByID[d.OwnerID]; eq != nil {
			enrichItemFromEquipment(&item, eq)
			pictureOfEquipment(&item, eq)
		}
		items = append(items, item)
	}
	return searchSection(items, unlimited), nil
}

// searchInterventions matches the past work by its comment, place, done by,
// the label of a one-off repair and the name of its task, and answers its
// section: the rows whose name matches first, then by date, newest first
// (doc/gui/search.md, "Results").
func (h *Handler) searchInterventions(q string, interventions []models.Intervention, taskByID map[int]*models.Task, equipmentByID map[int]*models.Equipment, unlimited bool) models.SearchSection {
	type ranked struct {
		inv       *models.Intervention
		name      string
		label     string
		taskName  string
		nameMatch bool
	}
	var matched []ranked
	for i := range interventions {
		inv := &interventions[i]
		label, taskName := interventionNames(inv, taskByID)
		name := label
		if name == "" {
			name = taskName
		}
		m, nameMatch := logic.Match(q, name, strOf(inv.Comments), strOf(inv.Location), strOf(inv.PerformedBy), label, taskName)
		if m {
			matched = append(matched, ranked{inv, name, label, taskName, nameMatch})
		}
	}
	sort.SliceStable(matched, func(i, j int) bool {
		a, b := matched[i], matched[j]
		if a.nameMatch != b.nameMatch {
			return a.nameMatch
		}
		if a.inv.Date != b.inv.Date {
			return a.inv.Date > b.inv.Date
		}
		return a.inv.ID > b.inv.ID
	})
	items := make([]models.SearchItem, 0, len(matched))
	for _, r := range matched {
		inv := r.inv
		item := models.SearchItem{
			ID:   inv.ID,
			Name: r.name,
			Date: inv.Date,
			// Past work's picture is its first photo, or a check mark.
			PhotoURL: inv.PhotoURL,
			Passage: logic.Passage(q, r.name, strOf(inv.Comments), strOf(inv.Location),
				strOf(inv.PerformedBy), r.label, r.taskName),
		}
		// The intervention's equipment, or its task's when the row predates
		// the column.
		eqID := 0
		if inv.EquipmentID != nil {
			eqID = *inv.EquipmentID
		} else if inv.TaskID != nil {
			if t := taskByID[*inv.TaskID]; t != nil {
				eqID = t.EquipmentID
			}
		}
		if eq := equipmentByID[eqID]; eq != nil {
			// A past work's picture is its first photo or a check mark,
			// never its equipment's: only its name and mark come from the
			// equipment.
			enrichItemFromEquipment(&item, eq)
		}
		items = append(items, item)
	}
	return searchSection(items, unlimited)
}

// enrichItemFromEquipment fills what a row shows of its equipment: its id
// and name, and the out-of-service mark. The row's picture is the caller's
// to fill (doc/gui/photos.md, "Where they show").
func enrichItemFromEquipment(item *models.SearchItem, eq *models.Equipment) {
	item.EquipmentID = eq.ID
	item.EquipmentName = eq.Name
	if eq.IsDecommissioned() {
		item.DecommissionedAt = eq.DecommissionedAt
	}
}

// pictureOfEquipment fills a row's picture from its equipment: the
// equipment's main photo, or its emoji when it has none or its file is gone
// from the server (doc/gui/photos.md, "Main photo"). A photo whose file is
// missing is never sent as photo_url.
func pictureOfEquipment(item *models.SearchItem, eq *models.Equipment) {
	if eq.Photo != nil && !eq.Photo.Missing {
		item.PhotoURL = eq.Photo.Url
		return
	}
	item.Icon = eq.Icon
}

// groupNameOf returns the name of an equipment's group, "" when it has none.
func groupNameOf(eq *models.Equipment, groupName map[int]string) string {
	if eq.GroupID == nil {
		return ""
	}
	return groupName[*eq.GroupID]
}

// interventionNames returns the label of a one-off repair and the name of its
// task, either of which may be empty.
func interventionNames(inv *models.Intervention, taskByID map[int]*models.Task) (label, taskName string) {
	if inv.ExceptionalLabel != nil {
		label = *inv.ExceptionalLabel
	}
	if inv.TaskID != nil {
		if t := taskByID[*inv.TaskID]; t != nil {
			taskName = t.Name
		}
	}
	return label, taskName
}

// strOf returns the value of an optional text, "" when absent.
func strOf(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
