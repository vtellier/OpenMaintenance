package tests

import (
	"net/http"
	"testing"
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
