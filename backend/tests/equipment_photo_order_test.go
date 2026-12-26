package tests

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/labstack/echo/v4"
)

// Issue #365: the user chooses the order of an equipment's own photos
// (doc/file-storage.md, "Equipment photos"; doc/gui/photos.md, "Order of the
// photos").

func putPhotoOrder(t *testing.T, e *echo.Echo, equipmentID int, names ...string) *httptest.ResponseRecorder {
	t.Helper()
	body, err := json.Marshal(map[string]any{"names": names})
	if err != nil {
		t.Fatalf("marshal the order: %v", err)
	}
	req := httptest.NewRequest(http.MethodPut, "/api/equipments/"+itoa(equipmentID)+"/photos/order", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

// photoNames are the stored names the equipment's photos list answers, in order.
func photoNames(t *testing.T, e *echo.Echo, equipmentID int) []string {
	t.Helper()
	var names []string
	for _, p := range listEquipmentPhotos(t, e, equipmentID) {
		names = append(names, p.Name)
	}
	return names
}

// The order stored is the order listed; it does not choose the main photo, and
// a photo added afterwards goes to the end.
func TestOrderEquipmentPhotos(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)
	a := mustAddEquipmentPhoto(t, e, id, "a.png").Name
	b := mustAddEquipmentPhoto(t, e, id, "b.png").Name
	c := mustAddEquipmentPhoto(t, e, id, "c.png").Name

	rec := putPhotoOrder(t, e, id, c, a, b)

	if rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	if got, want := photoNames(t, e, id), []string{c, a, b}; !slices.Equal(got, want) {
		t.Errorf("list = %v, want %v", got, want)
	}
	assertMainPhoto(t, e, id, a)
	d := mustAddEquipmentPhoto(t, e, id, "d.png").Name
	if got, want := photoNames(t, e, id), []string{c, a, b, d}; !slices.Equal(got, want) {
		t.Errorf("list after an upload = %v, want %v", got, want)
	}
	// Deleting the main one makes the next one in this order the main one.
	if rec := deleteOwnPhoto(e, id, a); rec.Code != http.StatusNoContent {
		t.Fatalf("delete: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	assertMainPhoto(t, e, id, b)
}

// An order that is not every photo of its own exactly once — the photos have
// changed since the form opened — is refused and stores nothing.
func TestOrderEquipmentPhotos_ThePhotosHaveChanged(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)
	otherID := seedEquipment(t, h)
	a := mustAddEquipmentPhoto(t, e, id, "a.png").Name
	b := mustAddEquipmentPhoto(t, e, id, "b.png").Name
	c := mustAddEquipmentPhoto(t, e, id, "c.png").Name
	other := mustAddEquipmentPhoto(t, e, otherID, "other.png").Name

	for name, names := range map[string][]string{
		"one named twice":                       {c, c, a},
		"one named twice, all of them there":    {c, b, a, c},
		"one left out":                          {c, a},
		"one that is not there":                 {c, b, a, "0123456789abcdef0123456789abcdef.png"},
		"one that is not there, in place of it": {c, b, "0123456789abcdef0123456789abcdef.png"},
		"another equipment's":                   {c, b, other},
		"none":                                  {},
	} {
		t.Run(name, func(t *testing.T) {
			rec := putPhotoOrder(t, e, id, names...)

			if rec.Code != http.StatusConflict || errorOf(t, rec) != "The photos have changed. Close and try again." {
				t.Errorf("got %d (%s), want 409 The photos have changed. Close and try again.", rec.Code, rec.Body.String())
			}
			if got, want := photoNames(t, e, id), []string{a, b, c}; !slices.Equal(got, want) {
				t.Errorf("list = %v, want %v, unchanged", got, want)
			}
		})
	}
}

// A photo added after a delete goes after the last one, never into a position
// another holds: it is listed last, and takes over from the main one only in
// its turn.
func TestAddEquipmentPhoto_AfterADelete(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)
	a := mustAddEquipmentPhoto(t, e, id, "a.png").Name
	b := mustAddEquipmentPhoto(t, e, id, "b.png").Name
	c := mustAddEquipmentPhoto(t, e, id, "c.png").Name
	if rec := deleteOwnPhoto(e, id, a); rec.Code != http.StatusNoContent {
		t.Fatalf("delete: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	d := mustAddEquipmentPhoto(t, e, id, "d.png").Name

	if got, want := photoNames(t, e, id), []string{b, c, d}; !slices.Equal(got, want) {
		t.Errorf("list = %v, want %v", got, want)
	}
	var positions int
	if err := h.DB.QueryRow(
		`SELECT COUNT(DISTINCT position) FROM equipment_photos WHERE equipment_id = ?`, id,
	).Scan(&positions); err != nil {
		t.Fatalf("read the positions: %v", err)
	}
	if positions != 3 {
		t.Errorf("%d positions for 3 photos, want one each", positions)
	}
	// b took over from a; c is next.
	if rec := deleteOwnPhoto(e, id, b); rec.Code != http.StatusNoContent {
		t.Fatalf("delete the main one: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	assertMainPhoto(t, e, id, c)
}
