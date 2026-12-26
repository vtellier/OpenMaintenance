package tests

import (
	"encoding/json"
	"net/http"
	"path/filepath"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// Issue #317, slice 3, and #365: GET /api/equipments/{id}/photos
// (doc/file-storage.md, "All the photos of an equipment") — the equipment's
// own photos in their order, then its tasks' and its interventions', newest
// first, each a File with its source and whether it is the main photo.

// photoSourceAnswer is the source an item of the list carries.
type photoSourceAnswer struct {
	Type string `json:"type"`
	ID   int    `json:"id"`
	Name string `json:"name"`
	Date string `json:"date"`
}

// equipmentPhotoAnswer is one item of the list: a File with its source and
// its main flag.
type equipmentPhotoAnswer struct {
	generated.FileInfo
	Source     photoSourceAnswer  `json:"source"`
	Main       bool               `json:"main"`
	CopiedFrom *photoSourceAnswer `json:"copied_from"`
}

func listEquipmentPhotos(t *testing.T, e *echo.Echo, equipmentID int) []equipmentPhotoAnswer {
	t.Helper()
	rec := request(e, http.MethodGet, "/api/equipments/"+itoa(equipmentID)+"/photos")
	if rec.Code != http.StatusOK {
		t.Fatalf("list photos: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var list []equipmentPhotoAnswer
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
		t.Fatalf("decode photos list: %v", err)
	}
	return list
}

func TestListEquipmentPhotos_OwnFirstThenTheOthersNewestFirst(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)
	excID := seedExceptionalIntervention(t, h, eqID, "Repair", "2020-01-01")

	own := mustAddEquipmentPhoto(t, e, eqID, "engine.png")
	plate := mustAddEquipmentPhoto(t, e, eqID, "plate.png")
	taskPhoto1 := mustUploadTaskPhoto(t, e, taskID, "t1.png")
	taskPhoto2 := mustUploadTaskPhoto(t, e, taskID, "t2.png")
	invPhoto := decodeFile(t, uploadPhoto(t, e, invID, "i.png", pngBytes))
	excPhoto := decodeFile(t, uploadPhoto(t, e, excID, "e.png", pngBytes))

	// Pin the upload times, oldest to newest: plate, taskPhoto1, invPhoto,
	// taskPhoto2, excPhoto, own. The equipment's own ones keep their order,
	// whatever their times.
	base := time.Now()
	setPhotoUploadedAt(t, h, "task_files", "task_id", taskID, taskPhoto1.Name, base.Add(-5*time.Hour))
	setPhotoUploadedAt(t, h, "intervention_files", "intervention_id", invID, invPhoto.Name, base.Add(-4*time.Hour))
	setPhotoUploadedAt(t, h, "task_files", "task_id", taskID, taskPhoto2.Name, base.Add(-3*time.Hour))
	setPhotoUploadedAt(t, h, "intervention_files", "intervention_id", excID, excPhoto.Name, base.Add(-2*time.Hour))
	setPhotoUploadedAt(t, h, "equipment_photos", "equipment_id", eqID, own.Name, base.Add(-time.Hour))
	setPhotoUploadedAt(t, h, "equipment_photos", "equipment_id", eqID, plate.Name, base.Add(-6*time.Hour))

	list := listEquipmentPhotos(t, e, eqID)
	if len(list) != 6 {
		t.Fatalf("got %d photos, want 6: %+v", len(list), list)
	}

	// Each with the File the upload answered and its source: the task's name,
	// the one-off repair's label, the intervention's date.
	wantFiles := []generated.FileInfo{own, plate, excPhoto, taskPhoto2, invPhoto, taskPhoto1}
	wantSources := []photoSourceAnswer{
		{Type: "equipment", ID: eqID, Name: "Engine"},
		{Type: "equipment", ID: eqID, Name: "Engine"},
		{Type: "intervention", ID: excID, Name: "Repair", Date: "2020-01-01"},
		{Type: "task", ID: taskID, Name: "Oil change"},
		{Type: "intervention", ID: invID, Name: "Oil change", Date: today()},
		{Type: "task", ID: taskID, Name: "Oil change"},
	}
	for i := range wantFiles {
		if list[i].Name != wantFiles[i].Name || list[i].Url != wantFiles[i].Url {
			t.Errorf("photo %d = %q (%s), want %q (%s)", i, list[i].Name, list[i].Url, wantFiles[i].Name, wantFiles[i].Url)
		}
		if list[i].Source != wantSources[i] {
			t.Errorf("photo %d source = %+v, want %+v", i, list[i].Source, wantSources[i])
		}
		if list[i].Missing {
			t.Errorf("photo %d reported missing, want it there", i)
		}
		if list[i].Main != (i == 0) {
			t.Errorf("photo %d main = %v, want the first one alone", i, list[i].Main)
		}
	}
}

// A photo whose file is gone stays in the list, flagged missing, as the
// File object rules it (doc/file-storage.md, "List endpoints").
func TestListEquipmentPhotos_KeepsAPhotoWhoseFileIsGone(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	photo := mustUploadTaskPhoto(t, e, taskID, "gone.png")
	removeFromDisk(t, filepath.Join(taskPhotoDir(baseDir, eqID, taskID), photo.Name))

	list := listEquipmentPhotos(t, e, eqID)
	if len(list) != 1 {
		t.Fatalf("got %d photos, want 1: %+v", len(list), list)
	}
	if !list[0].Missing || list[0].Size != 0 {
		t.Errorf("photo = missing %v, size %d, want missing, size 0", list[0].Missing, list[0].Size)
	}
	if list[0].Source.Type != "task" || list[0].Source.ID != taskID {
		t.Errorf("source = %+v, want the task %d", list[0].Source, taskID)
	}
}

// An equipment with no photo answers an empty list; an unknown equipment
// answers 404; another equipment's photos are not listed.
func TestListEquipmentPhotos_EmptyUnknownAndScoped(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	otherID := seedEquipment(t, h)
	mustPutEquipmentPhoto(t, e, otherID, "other.png")

	if list := listEquipmentPhotos(t, e, eqID); len(list) != 0 {
		t.Errorf("got %d photos, want none: %+v", len(list), list)
	}
	rec := request(e, http.MethodGet, "/api/equipments/999/photos")
	if rec.Code != http.StatusNotFound {
		t.Errorf("unknown equipment: expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}
}
