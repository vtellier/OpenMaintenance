package tests

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// Issue #365: an equipment has any number of photos of its own, and at most
// one of them is its main photo (doc/file-storage.md, "Equipment photos";
// doc/gui/photos.md, "Main photo").

func postEquipmentPhoto(e *echo.Echo, equipmentID int, filename string, content []byte) *httptest.ResponseRecorder {
	return uploadMethod(e, nil, http.MethodPost, "/api/equipments/"+itoa(equipmentID)+"/photos", filename, content)
}

// mustAddEquipmentPhoto uploads a png as one more photo of the equipment.
func mustAddEquipmentPhoto(t *testing.T, e *echo.Echo, equipmentID int, filename string) generated.FileInfo {
	t.Helper()
	rec := postEquipmentPhoto(e, equipmentID, filename, pngBytes)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST photo: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
	var f generated.FileInfo
	if err := json.Unmarshal(rec.Body.Bytes(), &f); err != nil {
		t.Fatalf("decode POST photo response: %v", err)
	}
	return f
}

// assertMainPhoto fails unless the equipment's answers, on its own and in the
// space's list, carry want as photo; a want of "" is no photo at all.
func assertMainPhoto(t *testing.T, e *echo.Echo, equipmentID int, want string) {
	t.Helper()
	check := func(where string, a equipmentAnswer) {
		t.Helper()
		got := ""
		if a.Photo != nil {
			got = a.Photo.Name
		}
		if got != want {
			t.Errorf("%s: photo = %q, want %q", where, got, want)
		}
	}
	check("the equipment", getEquipmentAnswer(t, e, equipmentID))
	for _, a := range listEquipmentAnswers(t, e) {
		if a.ID == equipmentID {
			check("the list", a)
		}
	}
}

// A photo is added to the equipment's own ones; only the first one of an
// equipment with none becomes the main one, and it is the only one the
// equipment's answers carry.
func TestAddEquipmentPhoto_TheFirstOneBecomesTheMainOne(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)

	first := mustAddEquipmentPhoto(t, e, id, "plate.png")
	if first.OriginalName != "plate.png" || first.MimeType != "image/png" || first.Missing {
		t.Errorf("first = %+v, want plate.png, image/png, not missing", first)
	}
	if want := "/api/equipments/" + itoa(id) + "/photo/" + first.Name; first.Url != want {
		t.Errorf("url = %q, want %q", first.Url, want)
	}
	assertMainPhoto(t, e, id, first.Name)

	second := mustAddEquipmentPhoto(t, e, id, "purchase.png")
	assertMainPhoto(t, e, id, first.Name)
	if n := equipmentPhotoRows(t, h, id); n != 2 {
		t.Errorf("equipment_photos has %d rows, want 2", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 2 {
		t.Errorf("%d files in the photo directory, want 2", n)
	}
	for _, url := range []string{first.Url, second.Url} {
		if rec := request(e, http.MethodGet, url); rec.Code != http.StatusOK {
			t.Errorf("serve %s: expected 200, got %d (%s)", url, rec.Code, rec.Body.String())
		}
	}
}

// The upload is a photo upload: up to 10 MB, not the 1 MB of the other
// routes, with the photo kinds' refusals, and only on an equipment there is.
func TestAddEquipmentPhoto_Refusals(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	big := append(append([]byte{}, pngBytes...), make([]byte, 3<<20)...)
	if rec := postEquipmentPhoto(e, id, "big.png", big); rec.Code != http.StatusCreated {
		t.Errorf("a 3 MB photo: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
	if rec := postEquipmentPhoto(e, id, "huge.png", make([]byte, 10<<20+1)); rec.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("over the cap: expected 413, got %d (%s)", rec.Code, rec.Body.String())
	}
	if rec := postEquipmentPhoto(e, id, "notes.txt", []byte("not an image")); rec.Code != http.StatusUnsupportedMediaType {
		t.Errorf("text: expected 415, got %d (%s)", rec.Code, rec.Body.String())
	}
	if rec := postEquipmentPhoto(e, 999, "plate.png", pngBytes); rec.Code != http.StatusNotFound {
		t.Errorf("unknown equipment: expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}
	if n := equipmentPhotoRows(t, h, id); n != 1 {
		t.Errorf("equipment_photos has %d rows, want the 3 MB photo alone", n)
	}
}

// Setting the main photo deletes nothing: an upload is added at the end, and
// the previous main photo stays among the photos.
func TestPutEquipmentPhoto_UploadKeepsThePreviousOne(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)
	first := mustAddEquipmentPhoto(t, e, id, "plate.png")

	second := mustPutEquipmentPhoto(t, e, id, "new.png")

	assertMainPhoto(t, e, id, second.Name)
	if n := equipmentPhotoRows(t, h, id); n != 2 {
		t.Errorf("equipment_photos has %d rows, want 2", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 2 {
		t.Errorf("%d files in the photo directory, want 2", n)
	}
	if rec := request(e, http.MethodGet, first.Url); rec.Code != http.StatusOK {
		t.Errorf("serve the previous one: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// "from" naming one of the equipment's own photos makes it the main one:
// nothing is copied.
func TestPutEquipmentPhoto_FromAnOwnPhoto(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)
	first := mustAddEquipmentPhoto(t, e, id, "plate.png")
	second := mustAddEquipmentPhoto(t, e, id, "purchase.png")

	chosen := mustPutEquipmentPhotoFrom(t, e, id, second.Url)

	if chosen.Name != second.Name || chosen.Url != second.Url || chosen.OriginalName != "purchase.png" {
		t.Errorf("answer = %+v, want the File %+v", chosen, second)
	}
	assertMainPhoto(t, e, id, second.Name)
	mustPutEquipmentPhotoFrom(t, e, id, first.Url)
	assertMainPhoto(t, e, id, first.Name)
	if n := equipmentPhotoRows(t, h, id); n != 2 {
		t.Errorf("equipment_photos has %d rows, want 2", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 2 {
		t.Errorf("%d files in the photo directory, want 2", n)
	}
}

// A "from" that looks like an own photo but is not one of this equipment's,
// or whose file is gone, is refused and leaves the main photo as it was.
func TestPutEquipmentPhoto_FromRefusesWhatIsNotAnOwnPhoto(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)
	otherID := seedEquipment(t, h)
	main := mustAddEquipmentPhoto(t, e, id, "plate.png")
	gone := mustAddEquipmentPhoto(t, e, id, "gone.png")
	other := mustAddEquipmentPhoto(t, e, otherID, "other.png")
	removeFromDisk(t, filepath.Join(equipmentPhotoDir(baseDir, id), gone.Name))

	for name, from := range map[string]string{
		"another equipment's photo":         other.Url,
		"another equipment's name under it": "/api/equipments/" + itoa(id) + "/photo/" + other.Name,
		"a name that is not there":          "/api/equipments/" + itoa(id) + "/photo/0123456789abcdef0123456789abcdef.png",
		"a photo whose file is gone":        gone.Url,
	} {
		t.Run(name, func(t *testing.T) {
			rec := putEquipmentPhotoFrom(t, e, id, from)
			if rec.Code != http.StatusBadRequest || errorOf(t, rec) != "Photo not found on this equipment" {
				t.Errorf("got %d (%s), want 400 Photo not found on this equipment", rec.Code, rec.Body.String())
			}
			assertMainPhoto(t, e, id, main.Name)
		})
	}
	assertMainPhoto(t, e, otherID, other.Name)
}

// "Stop using as main photo" keeps the photo and no other takes its place,
// also not one added later: the equipment has photos and no main one.
func TestDeleteEquipmentMainPhoto_KeepsThePhoto(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)
	first := mustAddEquipmentPhoto(t, e, id, "plate.png")
	mustAddEquipmentPhoto(t, e, id, "purchase.png")
	stop := func() {
		t.Helper()
		rec := request(e, http.MethodDelete, "/api/equipments/"+itoa(id)+"/photo")
		if rec.Code != http.StatusNoContent {
			t.Fatalf("DELETE photo: expected 204, got %d (%s)", rec.Code, rec.Body.String())
		}
	}

	stop()

	assertMainPhoto(t, e, id, "")
	got := search(t, e, nil, "my-space", url.Values{"q": {"Engine"}})
	if len(got.Equipments.Items) != 1 || got.Equipments.Items[0].PhotoURL != "" {
		t.Errorf("search = %+v, want the equipment with no photo", got.Equipments.Items)
	}
	if n := equipmentPhotoRows(t, h, id); n != 2 {
		t.Errorf("equipment_photos has %d rows, want 2", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 2 {
		t.Errorf("%d files in the photo directory, want 2", n)
	}
	if rec := request(e, http.MethodGet, first.Url); rec.Code != http.StatusOK {
		t.Errorf("serve the unmarked photo: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Again, when there is none.
	stop()

	mustAddEquipmentPhoto(t, e, id, "later.png")
	assertMainPhoto(t, e, id, "")
}

func deleteOwnPhoto(e *echo.Echo, equipmentID int, name string) *httptest.ResponseRecorder {
	return request(e, http.MethodDelete, "/api/equipments/"+itoa(equipmentID)+"/photos/"+name)
}

// Deleting the main photo makes the next one, in the order, the main one, or
// the first one when it was the last; deleting another changes nothing. The
// row and the file go.
func TestDeleteEquipmentPhotoFile_TheNextOneTakesOver(t *testing.T) {
	tests := []struct {
		name string
		// Photos 0 to 2 are added in this order; main is the one chosen before
		// the delete, -1 for none.
		main, deleted, wantMain int
	}{
		{name: "the first, main: the next one", main: 0, deleted: 0, wantMain: 1},
		{name: "a middle one, main: the next one", main: 1, deleted: 1, wantMain: 2},
		{name: "the last, main: the first one", main: 2, deleted: 2, wantMain: 0},
		{name: "not the main one: the main one stays", main: 2, deleted: 0, wantMain: 2},
		{name: "no main one: still none", main: -1, deleted: 1, wantMain: -1},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			e, h, baseDir := newTestServer(t)
			id := seedEquipment(t, h)
			var photos []generated.FileInfo
			for _, name := range []string{"0.png", "1.png", "2.png"} {
				photos = append(photos, mustAddEquipmentPhoto(t, e, id, name))
			}
			if tt.main < 0 {
				request(e, http.MethodDelete, "/api/equipments/"+itoa(id)+"/photo")
			} else {
				mustPutEquipmentPhotoFrom(t, e, id, photos[tt.main].Url)
			}

			rec := deleteOwnPhoto(e, id, photos[tt.deleted].Name)

			if rec.Code != http.StatusNoContent {
				t.Fatalf("expected 204, got %d (%s)", rec.Code, rec.Body.String())
			}
			want := ""
			if tt.wantMain >= 0 {
				want = photos[tt.wantMain].Name
			}
			assertMainPhoto(t, e, id, want)
			if n := equipmentPhotoRows(t, h, id); n != 2 {
				t.Errorf("equipment_photos has %d rows, want 2", n)
			}
			if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 2 {
				t.Errorf("%d files in the photo directory, want 2", n)
			}
			if rec := request(e, http.MethodGet, photos[tt.deleted].Url); rec.Code != http.StatusNotFound {
				t.Errorf("serve the deleted photo: expected 404, got %d (%s)", rec.Code, rec.Body.String())
			}
		})
	}
}

// When the last photo of its own is deleted, the icon stands in; the next one
// added is the first again, so it becomes the main one.
func TestDeleteEquipmentPhotoFile_TheLastOne(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)
	only := mustAddEquipmentPhoto(t, e, id, "plate.png")

	if rec := deleteOwnPhoto(e, id, only.Name); rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	assertMainPhoto(t, e, id, "")

	again := mustAddEquipmentPhoto(t, e, id, "again.png")
	assertMainPhoto(t, e, id, again.Name)
}

// A name that is not one of this equipment's own photos deletes nothing.
func TestDeleteEquipmentPhotoFile_NotFound(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)
	otherID := seedEquipment(t, h)
	main := mustAddEquipmentPhoto(t, e, id, "plate.png")
	other := mustAddEquipmentPhoto(t, e, otherID, "other.png")

	for _, name := range []string{other.Name, "0123456789abcdef0123456789abcdef.png"} {
		if rec := deleteOwnPhoto(e, id, name); rec.Code != http.StatusNotFound {
			t.Errorf("delete %s: expected 404, got %d (%s)", name, rec.Code, rec.Body.String())
		}
	}
	assertMainPhoto(t, e, id, main.Name)
	assertMainPhoto(t, e, otherID, other.Name)
}
