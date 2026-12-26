package tests

import (
	"net/http"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// Issue #365: a task's or an intervention's photo made the main one is copied
// to the equipment's own photos, once (doc/file-storage.md, "Equipment
// photos"; doc/gui/photos.md, "Main photo").

// Choosing the same photo again uses the copy there is: it becomes the main
// one, and nothing is copied.
func TestPutEquipmentPhoto_FromAPhotoAlreadyCopiedUsesTheCopy(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)
	plate := mustAddEquipmentPhoto(t, e, eqID, "plate.png")
	sources := map[string]string{
		"a task photo":          mustUploadTaskPhoto(t, e, taskID, "t.png").Url,
		"an intervention photo": decodeFile(t, uploadPhoto(t, e, invID, "i.png", pngBytes)).Url,
	}

	rows := 1
	for name, from := range sources {
		t.Run(name, func(t *testing.T) {
			copied := mustPutEquipmentPhotoFrom(t, e, eqID, from)
			rows++
			mustPutEquipmentPhotoFrom(t, e, eqID, plate.Url)

			again := mustPutEquipmentPhotoFrom(t, e, eqID, from)

			if again.Name != copied.Name || again.Url != copied.Url || again.OriginalName != copied.OriginalName {
				t.Errorf("answer = %+v, want the copy %+v", again, copied)
			}
			assertMainPhoto(t, e, eqID, copied.Name)
			if n := equipmentPhotoRows(t, h, eqID); n != rows {
				t.Errorf("equipment_photos has %d rows, want %d", n, rows)
			}
			if n := countFiles(t, equipmentPhotoDir(baseDir, eqID)); n != rows {
				t.Errorf("%d files in the photo directory, want %d", n, rows)
			}
			if rec := request(e, http.MethodGet, from); rec.Code != http.StatusOK {
				t.Errorf("serve the original: expected 200, got %d (%s)", rec.Code, rec.Body.String())
			}
		})
	}
}

// sameSource fails unless got is the source want, nil being none.
func sameSource(t *testing.T, what string, got, want *photoSourceAnswer) {
	t.Helper()
	if (got == nil) != (want == nil) || (got != nil && *got != *want) {
		t.Errorf("%s: copied_from = %+v, want %+v", what, got, want)
	}
}

// A copied photo shows once: the list leaves the original out and says where
// the copy comes from, while the task and the past work keep their own.
func TestListEquipmentPhotos_ACopyStandsForItsOriginal(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)
	plate := mustAddEquipmentPhoto(t, e, eqID, "plate.png")
	taskPhoto := mustUploadTaskPhoto(t, e, taskID, "t.png")
	invPhoto := decodeFile(t, uploadPhoto(t, e, invID, "i.png", pngBytes))
	other := mustUploadTaskPhoto(t, e, taskID, "other.png")

	taskCopy := mustPutEquipmentPhotoFrom(t, e, eqID, taskPhoto.Url)
	invCopy := mustPutEquipmentPhotoFrom(t, e, eqID, invPhoto.Url)

	list := listEquipmentPhotos(t, e, eqID)
	want := []struct {
		name string
		from *photoSourceAnswer
	}{
		{name: plate.Name},
		{name: taskCopy.Name, from: &photoSourceAnswer{Type: "task", ID: taskID, Name: "Oil change"}},
		{name: invCopy.Name, from: &photoSourceAnswer{Type: "intervention", ID: invID, Name: "Oil change", Date: today()}},
		{name: other.Name},
	}
	if len(list) != len(want) {
		t.Fatalf("got %d photos, want %d: %+v", len(list), len(want), list)
	}
	for i, w := range want {
		if list[i].Name != w.name {
			t.Errorf("photo %d = %q, want %q", i, list[i].Name, w.name)
		}
		sameSource(t, "photo "+itoa(i), list[i].CopiedFrom, w.from)
	}
	for url, name := range map[string]string{
		"/api/tasks/" + itoa(taskID) + "/files":        taskPhoto.Name,
		"/api/interventions/" + itoa(invID) + "/files": invPhoto.Name,
	} {
		rec := request(e, http.MethodGet, url)
		if !strings.Contains(rec.Body.String(), name) {
			t.Errorf("GET %s = %s, want the original %s still listed", url, rec.Body.String(), name)
		}
	}
}

// Deleting the copy brings the original back into the list.
func TestListEquipmentPhotos_DeletingTheCopyBringsTheOriginalBack(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	original := mustUploadTaskPhoto(t, e, taskID, "t.png")
	copied := mustPutEquipmentPhotoFrom(t, e, eqID, original.Url)

	if rec := deleteOwnPhoto(e, eqID, copied.Name); rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	list := listEquipmentPhotos(t, e, eqID)
	if len(list) != 1 || list[0].Name != original.Name || list[0].Source.Type != "task" {
		t.Errorf("list = %+v, want the task's original alone", list)
	}
}

// Once the original is deleted, or its intervention has moved to another
// equipment, the copy is a photo like any other: no copied_from. A moved
// original is listed on the equipment it is on.
func TestListEquipmentPhotos_ACopyWhoseOriginalIsGone(t *testing.T) {
	tests := []struct {
		name string
		// gone takes the original away from the equipment.
		gone func(t *testing.T, e *echo.Echo, invID, otherTaskID int, original generated.FileInfo)
		// otherHas says the other equipment lists the original afterwards.
		otherHas bool
	}{
		{name: "the original is deleted", gone: func(t *testing.T, e *echo.Echo, invID, _ int, original generated.FileInfo) {
			if rec := request(e, http.MethodDelete, original.Url); rec.Code != http.StatusNoContent {
				t.Fatalf("delete the original: expected 204, got %d (%s)", rec.Code, rec.Body.String())
			}
		}},
		{name: "its intervention moves to another equipment", otherHas: true, gone: func(t *testing.T, e *echo.Echo, invID, otherTaskID int, _ generated.FileInfo) {
			rec := putIntervention(t, e, invID, map[string]any{"task_id": otherTaskID, "date": today()})
			if rec.Code != http.StatusOK {
				t.Fatalf("move: expected 200, got %d (%s)", rec.Code, rec.Body.String())
			}
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			e, h, _ := newTestServer(t)
			eqID := seedEquipment(t, h)
			otherID := seedEquipment(t, h)
			invID := seedIntervention(t, h, eqID, seedTask(t, h, eqID))
			otherTaskID := seedTask(t, h, otherID)
			original := decodeFile(t, uploadPhoto(t, e, invID, "i.png", pngBytes))
			copied := mustPutEquipmentPhotoFrom(t, e, eqID, original.Url)

			tt.gone(t, e, invID, otherTaskID, original)

			list := listEquipmentPhotos(t, e, eqID)
			if len(list) != 1 || list[0].Name != copied.Name {
				t.Fatalf("list = %+v, want the copy alone", list)
			}
			sameSource(t, "the copy", list[0].CopiedFrom, nil)
			other := listEquipmentPhotos(t, e, otherID)
			if tt.otherHas != (len(other) == 1 && other[0].Name == original.Name) {
				t.Errorf("the other equipment lists %+v, want the original there: %v", other, tt.otherHas)
			}
		})
	}
}
