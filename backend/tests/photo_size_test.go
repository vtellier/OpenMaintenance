package tests

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// Issue #317, slice 2: small copies of photos (doc/file-storage.md, "Small
// copies of photos"; ADR 0015). The three photo routes take a size: the
// server makes the copy on the first request, as a JPEG turned the right way
// up, keeps it in cache/photos/ beside files/ (outside the backups), makes
// one copy at a time, and serves the original whenever a copy cannot be made.
// Browsers may keep photos: Cache-Control private, max-age=31536000, immutable.

const photoCacheControl = "private, max-age=31536000, immutable"

// realImage builds a w x h image, red on the left half, blue on the right.
func realImage(w, h int) *image.RGBA {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			if x < w/2 {
				img.SetRGBA(x, y, color.RGBA{255, 0, 0, 255})
			} else {
				img.SetRGBA(x, y, color.RGBA{0, 0, 255, 255})
			}
		}
	}
	return img
}

func realJPEG(t *testing.T, w, h int) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, realImage(w, h), &jpeg.Options{Quality: 90}); err != nil {
		t.Fatalf("encode jpeg: %v", err)
	}
	return buf.Bytes()
}

func realPNG(t *testing.T, w, h int) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, realImage(w, h)); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	return buf.Bytes()
}

// jpegWithEXIF splices an EXIF APP1 segment holding the orientation (a
// little-endian SHORT in IFD0) into a JPEG, right after SOI.
func jpegWithEXIF(t *testing.T, b []byte, orientation uint16) []byte {
	t.Helper()
	var order binary.ByteOrder = binary.LittleEndian
	tiff := new(bytes.Buffer)
	tiff.WriteString("II")
	for _, v := range []any{
		uint16(42), uint32(8), uint16(1), uint16(0x0112), uint16(3),
		uint32(1), orientation, uint16(0), uint32(0),
	} {
		if err := binary.Write(tiff, order, v); err != nil {
			t.Fatalf("write EXIF: %v", err)
		}
	}
	payload := append([]byte("Exif\x00\x00"), tiff.Bytes()...)
	seg := new(bytes.Buffer)
	seg.Write([]byte{0xFF, 0xE1})
	binary.Write(seg, binary.BigEndian, uint16(len(payload)+2))
	seg.Write(payload)
	out := append([]byte{}, b[:2]...)
	out = append(out, seg.Bytes()...)
	return append(out, b[2:]...)
}

// decodeImageBytes answers the dimensions and format of an image's bytes.
func decodeImageBytes(t *testing.T, b []byte) (int, int, string) {
	t.Helper()
	img, format, err := image.Decode(bytes.NewReader(b))
	if err != nil {
		t.Fatalf("decode served image: %v", err)
	}
	bnds := img.Bounds()
	return bnds.Dx(), bnds.Dy(), format
}

// pixelAt answers the color of one pixel of an image's bytes.
func pixelAt(t *testing.T, b []byte, x, y int) color.RGBA {
	t.Helper()
	img, _, err := image.Decode(bytes.NewReader(b))
	if err != nil {
		t.Fatalf("decode served image: %v", err)
	}
	return color.RGBAModel.Convert(img.At(x, y)).(color.RGBA)
}

// sizedCopyPath is where the copy of the photo stored under relDir/name is
// kept: cache/photos/<size>/<relDir>/<name>, with a .jpg extension.
func sizedCopyPath(baseDir, size, relDir, name string) string {
	ext := filepath.Ext(name)
	return filepath.Join(baseDir, "cache", "photos", size, relDir, strings.TrimSuffix(name, ext)+".jpg")
}

// assertCopy answers that GET url?size=<size> serves a JPEG copy of the
// wanted dimensions, kept at cacheFile, and that the photo may be kept by
// browsers.
func assertCopy(t *testing.T, e *echo.Echo, url, size, cacheFile string, wantW, wantH int) []byte {
	t.Helper()
	rec := request(e, http.MethodGet, url+"?size="+size)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET %s?size=%s: expected 200, got %d (%s)", url, size, rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Content-Type"); got != "image/jpeg" {
		t.Errorf("Content-Type = %q, want image/jpeg", got)
	}
	if got := rec.Header().Get("Content-Disposition"); got != "inline" {
		t.Errorf("Content-Disposition = %q, want inline", got)
	}
	if got := rec.Header().Get("Cache-Control"); got != photoCacheControl {
		t.Errorf("Cache-Control = %q, want %q", got, photoCacheControl)
	}
	w, h, format := decodeImageBytes(t, rec.Body.Bytes())
	if format != "jpeg" {
		t.Errorf("served format = %q, want jpeg", format)
	}
	if w != wantW || h != wantH {
		t.Errorf("served copy is %dx%d, want %dx%d", w, h, wantW, wantH)
	}
	if _, err := os.Stat(cacheFile); err != nil {
		t.Errorf("no copy kept at %s: %v", cacheFile, err)
	}
	return rec.Body.Bytes()
}

// assertOriginal answers that GET url serves the original bytes, with the
// photo's Cache-Control, and that no copy was kept at cacheFile (when given).
func assertOriginal(t *testing.T, e *echo.Echo, url string, original []byte, cacheFile string) {
	t.Helper()
	rec := request(e, http.MethodGet, url)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET %s: expected 200, got %d (%s)", url, rec.Code, rec.Body.String())
	}
	if !bytes.Equal(rec.Body.Bytes(), original) {
		t.Errorf("GET %s served %d bytes, want the original %d", url, rec.Body.Len(), len(original))
	}
	if got := rec.Header().Get("Cache-Control"); got != photoCacheControl {
		t.Errorf("Cache-Control = %q, want %q", got, photoCacheControl)
	}
	if cacheFile != "" {
		if _, err := os.Stat(cacheFile); !os.IsNotExist(err) {
			t.Errorf("a copy exists at %s, want none", cacheFile)
		}
	}
}

// A task photo larger than the small size is served as a JPEG copy of 200 px
// longest side, kept under cache/photos/small/, on the first request and
// again on the next; without a size, the original is served. A photo already
// smaller than the medium size is served as it is.
func TestPhotoSize_TaskPhoto(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	original := realJPEG(t, 400, 200)
	created := decodeFile(t, uploadTaskPhoto(t, e, taskID, "photo.jpg", original))
	url := created.Url
	relDir := filepath.Join("equipments", itoa(eqID), "tasks", itoa(taskID))
	smallCopy := sizedCopyPath(baseDir, "small", relDir, created.Name)
	mediumCopy := sizedCopyPath(baseDir, "medium", relDir, created.Name)

	first := assertCopy(t, e, url, "small", smallCopy, 200, 100)
	if bytes.Equal(first, original) {
		t.Errorf("the small copy is the original's bytes")
	}
	// The next request is served the same copy.
	second := assertCopy(t, e, url, "small", smallCopy, 200, 100)
	if !bytes.Equal(first, second) {
		t.Errorf("the second request served different bytes than the first")
	}

	// Without a size, the original, which browsers may keep too.
	assertOriginal(t, e, url, original, "")

	// Already smaller than medium: served as it is, no copy made.
	rec := request(e, http.MethodGet, url+"?size=medium")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET ?size=medium: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !bytes.Equal(rec.Body.Bytes(), original) {
		t.Errorf("?size=medium on a 400x200 photo served %d bytes, want the original %d", rec.Body.Len(), len(original))
	}
	if _, err := os.Stat(mediumCopy); !os.IsNotExist(err) {
		t.Errorf("a medium copy exists at %s, want none (the photo is already smaller)", mediumCopy)
	}
}

// A photo larger than the medium size gets a 1000 px copy.
func TestPhotoSize_MediumCopy(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	created := decodeFile(t, uploadTaskPhoto(t, e, taskID, "photo.jpg", realJPEG(t, 2000, 1000)))
	relDir := filepath.Join("equipments", itoa(eqID), "tasks", itoa(taskID))

	assertCopy(t, e, created.Url, "medium", sizedCopyPath(baseDir, "medium", relDir, created.Name), 1000, 500)
	assertCopy(t, e, created.Url, "small", sizedCopyPath(baseDir, "small", relDir, created.Name), 200, 100)
}

// The equipment's photo route takes a size too.
func TestPhotoSize_EquipmentPhotoRoute(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	original := realJPEG(t, 400, 200)
	rec := uploadEquipmentPhoto(t, e, eqID, "photo.jpg", original)
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT photo: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var photo generated.FileInfo
	if err := json.Unmarshal(rec.Body.Bytes(), &photo); err != nil {
		t.Fatalf("decode PUT photo response: %v", err)
	}
	relDir := filepath.Join("equipments", itoa(eqID), "photo")

	assertCopy(t, e, photo.Url, "small", sizedCopyPath(baseDir, "small", relDir, photo.Name), 200, 100)
	assertOriginal(t, e, photo.Url, original, "")
}

// The intervention's photo route takes a size too.
func TestPhotoSize_InterventionPhotoRoute(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)
	original := realJPEG(t, 400, 200)
	rec := uploadPhoto(t, e, invID, "photo.jpg", original)
	if rec.Code != http.StatusCreated {
		t.Fatalf("upload intervention photo: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
	photo := decodeFile(t, rec)
	relDir := filepath.Join("equipments", itoa(eqID), "interventions", itoa(invID))

	assertCopy(t, e, photo.Url, "small", sizedCopyPath(baseDir, "small", relDir, photo.Name), 200, 100)
	assertOriginal(t, e, photo.Url, original, "")
}

// A size that is not small or medium is no size: the original is served.
func TestPhotoSize_UnknownSizeServesTheOriginal(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	original := realJPEG(t, 400, 200)
	created := decodeFile(t, uploadTaskPhoto(t, e, taskID, "photo.jpg", original))
	relDir := filepath.Join("equipments", itoa(eqID), "tasks", itoa(taskID))

	for _, q := range []string{"?size=large", "?size=Small", "?size=", "?size=small%20"} {
		rec := request(e, http.MethodGet, created.Url+q)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s: expected 200, got %d (%s)", created.Url+q, rec.Code, rec.Body.String())
		}
		if !bytes.Equal(rec.Body.Bytes(), original) {
			t.Errorf("GET %s served %d bytes, want the original %d", q, rec.Body.Len(), len(original))
		}
	}
	if _, err := os.Stat(sizedCopyPath(baseDir, "small", relDir, created.Name)); !os.IsNotExist(err) {
		t.Errorf("a copy exists, want none for an unknown size")
	}
}

// A photo that cannot be decoded is served as the original, never an error.
func TestPhotoSize_UndecodablePhotoServesTheOriginal(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	created := decodeFile(t, uploadTaskPhoto(t, e, taskID, "photo.png", pngBytes))
	relDir := filepath.Join("equipments", itoa(eqID), "tasks", itoa(taskID))

	rec := request(e, http.MethodGet, created.Url+"?size=small")
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !bytes.Equal(rec.Body.Bytes(), pngBytes) {
		t.Errorf("served %d bytes, want the original %d", rec.Body.Len(), len(pngBytes))
	}
	if got := rec.Header().Get("Content-Type"); got != "image/png" {
		t.Errorf("Content-Type = %q, want the original's image/png", got)
	}
	if _, err := os.Stat(sizedCopyPath(baseDir, "small", relDir, created.Name)); !os.IsNotExist(err) {
		t.Errorf("a copy exists, want none for an undecodable photo")
	}
}

// A photo whose file is gone answers 404, with or without a size.
func TestPhotoSize_MissingPhotoIs404(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	created := decodeFile(t, uploadTaskPhoto(t, e, taskID, "photo.jpg", realJPEG(t, 400, 200)))
	removeFromDisk(t, filepath.Join(baseDir, "files", "equipments", itoa(eqID), "tasks", itoa(taskID), created.Name))

	for _, q := range []string{"", "?size=small"} {
		rec := request(e, http.MethodGet, created.Url+q)
		if rec.Code != http.StatusNotFound {
			t.Errorf("GET %s: expected 404, got %d (%s)", created.Url+q, rec.Code, rec.Body.String())
		}
	}
}

// The orientation a phone wrote in the photo is applied to the copy: a stored
// 400x200 JPEG with orientation 6 gives a 100x200 copy, top half red, bottom
// half blue.
func TestPhotoSize_OrientationApplied(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	content := jpegWithEXIF(t, realJPEG(t, 400, 200), 6)
	created := decodeFile(t, uploadTaskPhoto(t, e, taskID, "photo.jpg", content))

	rec := request(e, http.MethodGet, created.Url+"?size=small")
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	w, hh, _ := decodeImageBytes(t, rec.Body.Bytes())
	if w != 100 || hh != 200 {
		t.Fatalf("copy is %dx%d, want 100x200", w, hh)
	}
	// JPEG is lossy: sample the middle of each half and compare channels.
	if top := pixelAt(t, rec.Body.Bytes(), 50, 25); top.R < 200 || top.B > 80 {
		t.Errorf("top half pixel = %v, want red", top)
	}
	if bottom := pixelAt(t, rec.Body.Bytes(), 50, 175); bottom.B < 200 || bottom.R > 80 {
		t.Errorf("bottom half pixel = %v, want blue", bottom)
	}
}

// One copy is made at a time: concurrent requests for the same new copy all
// get the same complete copy (run with -race).
func TestPhotoSize_ConcurrentRequestsShareOneCopy(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	created := decodeFile(t, uploadTaskPhoto(t, e, taskID, "photo.jpg", realJPEG(t, 400, 200)))

	const n = 8
	bodies := make([][]byte, n)
	codes := make([]int, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			rec := request(e, http.MethodGet, created.Url+"?size=small")
			codes[i], bodies[i] = rec.Code, rec.Body.Bytes()
		}(i)
	}
	wg.Wait()
	for i := 0; i < n; i++ {
		if codes[i] != http.StatusOK {
			t.Errorf("request %d: got %d, want 200", i, codes[i])
		}
		if !bytes.Equal(bodies[i], bodies[0]) {
			t.Errorf("request %d got different bytes than request 0", i)
		}
	}
	w, hh, _ := decodeImageBytes(t, bodies[0])
	if w != 200 || hh != 100 {
		t.Errorf("copy is %dx%d, want 200x100", w, hh)
	}
}

// The copies live in cache/photos/, beside files/: the backups, which archive
// the database and the files/ tree, leave them out.
func TestPhotoSize_BackupLeavesTheCacheOut(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	created := decodeFile(t, uploadTaskPhoto(t, e, taskID, "photo.jpg", realJPEG(t, 400, 200)))
	rec := request(e, http.MethodGet, created.Url+"?size=small")
	if rec.Code != http.StatusOK {
		t.Fatalf("make the copy: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Restart the app with backups enabled: the backup runs at startup.
	h.DB.Close()
	dbPath := filepath.Join(baseDir, "maintenance.db")
	backupDir := filepath.Join(baseDir, "backups")
	database, err := db.InitDB(dbPath, "test", db.BackupConfig{Enabled: true, Path: backupDir, Keep: 7})
	if err != nil {
		t.Fatalf("InitDB with backup: %v", err)
	}
	database.Close()

	entries, err := readBackupArchive(onlyBackup(t, backupDir))
	if err != nil {
		t.Fatalf("read backup archive: %v", err)
	}
	photo := "files/equipments/" + itoa(eqID) + "/tasks/" + itoa(taskID) + "/" + created.Name
	if _, ok := entries[photo]; !ok {
		t.Errorf("the backup does not hold the photo %s; entries: %v", photo, entryNames(entries))
	}
	for name := range entries {
		if strings.HasPrefix(name, "cache/") {
			t.Errorf("the backup holds %s, want the cache left out", name)
		}
	}
}

// A copy is removed with its photo (doc/file-storage.md, "Small copies of
// photos"): deleting the photo takes its copies with it.
func TestPhotoSize_DeletedPhotoTakesItsCopies(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	created := decodeFile(t, uploadTaskPhoto(t, e, taskID, "photo.jpg", realJPEG(t, 2000, 1000)))
	relDir := filepath.Join("equipments", itoa(eqID), "tasks", itoa(taskID))
	smallCopy := sizedCopyPath(baseDir, "small", relDir, created.Name)
	mediumCopy := sizedCopyPath(baseDir, "medium", relDir, created.Name)
	assertCopy(t, e, created.Url, "small", smallCopy, 200, 100)
	assertCopy(t, e, created.Url, "medium", mediumCopy, 1000, 500)

	rec := request(e, http.MethodDelete, created.Url)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("DELETE photo: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	for _, f := range []string{smallCopy, mediumCopy} {
		if _, err := os.Stat(f); !os.IsNotExist(err) {
			t.Errorf("copy %s remains after its photo was deleted", f)
		}
	}
}

// A photo that stops being the main one keeps its copies: it is still one of
// the equipment's photos (#365).
func TestPhotoSize_EquipmentPhotoNoLongerMainKeepsItsCopies(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	relDir := filepath.Join("equipments", itoa(eqID), "photo")

	put := func(name string) generated.FileInfo {
		t.Helper()
		rec := uploadEquipmentPhoto(t, e, eqID, name, realJPEG(t, 400, 200))
		if rec.Code != http.StatusOK {
			t.Fatalf("PUT photo: expected 200, got %d (%s)", rec.Code, rec.Body.String())
		}
		var f generated.FileInfo
		if err := json.Unmarshal(rec.Body.Bytes(), &f); err != nil {
			t.Fatalf("decode PUT photo response: %v", err)
		}
		return f
	}

	first := put("first.jpg")
	firstCopy := sizedCopyPath(baseDir, "small", relDir, first.Name)
	assertCopy(t, e, first.Url, "small", firstCopy, 200, 100)

	// A new main photo leaves the first one, and its copy, where they are.
	put("second.jpg")
	if _, err := os.Stat(firstCopy); err != nil {
		t.Errorf("the previous photo's copy is gone: %v", err)
	}
}

// Deleting an owner — an equipment, a task, an intervention — takes the
// copies of its photos with it, like its files.
func TestPhotoSize_DeletedOwnerTakesTheCopies(t *testing.T) {
	t.Run("equipment", func(t *testing.T) {
		e, h, baseDir := newTestServer(t)
		eqID := seedEquipment(t, h)
		taskID := seedTask(t, h, eqID)
		invID := seedIntervention(t, h, eqID, taskID)
		taskPhoto := decodeFile(t, uploadTaskPhoto(t, e, taskID, "task.jpg", realJPEG(t, 400, 200)))
		invPhoto := decodeFile(t, uploadPhoto(t, e, invID, "inv.jpg", realJPEG(t, 400, 200)))
		assertCopy(t, e, taskPhoto.Url, "small", sizedCopyPath(baseDir, "small", filepath.Join("equipments", itoa(eqID), "tasks", itoa(taskID)), taskPhoto.Name), 200, 100)
		assertCopy(t, e, invPhoto.Url, "small", sizedCopyPath(baseDir, "small", filepath.Join("equipments", itoa(eqID), "interventions", itoa(invID)), invPhoto.Name), 200, 100)

		rec := request(e, http.MethodDelete, "/api/equipments/"+itoa(eqID))
		if rec.Code != http.StatusNoContent {
			t.Fatalf("DELETE equipment: expected 204, got %d (%s)", rec.Code, rec.Body.String())
		}
		for _, size := range []string{"small", "medium"} {
			dir := filepath.Join(baseDir, "cache", "photos", size, "equipments", itoa(eqID))
			if n := countFiles(t, dir); n != 0 {
				t.Errorf("%d copies remain under %s after the equipment was deleted", n, dir)
			}
		}
	})

	t.Run("task", func(t *testing.T) {
		e, h, baseDir := newTestServer(t)
		eqID := seedEquipment(t, h)
		taskID := seedTask(t, h, eqID)
		photo := decodeFile(t, uploadTaskPhoto(t, e, taskID, "task.jpg", realJPEG(t, 400, 200)))
		copy := sizedCopyPath(baseDir, "small", filepath.Join("equipments", itoa(eqID), "tasks", itoa(taskID)), photo.Name)
		assertCopy(t, e, photo.Url, "small", copy, 200, 100)

		rec := request(e, http.MethodDelete, "/api/tasks/"+itoa(taskID))
		if rec.Code != http.StatusNoContent {
			t.Fatalf("DELETE task: expected 204, got %d (%s)", rec.Code, rec.Body.String())
		}
		if _, err := os.Stat(copy); !os.IsNotExist(err) {
			t.Errorf("the task photo's copy %s remains after the task was deleted", copy)
		}
	})

	t.Run("intervention", func(t *testing.T) {
		e, h, baseDir := newTestServer(t)
		eqID := seedEquipment(t, h)
		taskID := seedTask(t, h, eqID)
		invID := seedIntervention(t, h, eqID, taskID)
		photo := decodeFile(t, uploadPhoto(t, e, invID, "inv.jpg", realJPEG(t, 400, 200)))
		copy := sizedCopyPath(baseDir, "small", filepath.Join("equipments", itoa(eqID), "interventions", itoa(invID)), photo.Name)
		assertCopy(t, e, photo.Url, "small", copy, 200, 100)

		rec := request(e, http.MethodDelete, "/api/interventions/"+itoa(invID))
		if rec.Code != http.StatusNoContent {
			t.Fatalf("DELETE intervention: expected 204, got %d (%s)", rec.Code, rec.Body.String())
		}
		if _, err := os.Stat(copy); !os.IsNotExist(err) {
			t.Errorf("the intervention photo's copy %s remains after the intervention was deleted", copy)
		}
	})
}

// An intervention moved to another equipment keeps its photos and their
// addresses; the copies keyed by the old path are removed, and the next
// request makes them again at the new path.
func TestPhotoSize_MovedInterventionTakesItsCopies(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eq1 := seedEquipment(t, h)
	task1 := seedTask(t, h, eq1)
	invID := seedIntervention(t, h, eq1, task1)
	photo := decodeFile(t, uploadPhoto(t, e, invID, "inv.jpg", realJPEG(t, 400, 200)))
	oldCopy := sizedCopyPath(baseDir, "small", filepath.Join("equipments", itoa(eq1), "interventions", itoa(invID)), photo.Name)
	assertCopy(t, e, photo.Url, "small", oldCopy, 200, 100)

	eq2 := seedEquipment(t, h)
	task2 := seedTask(t, h, eq2)
	rec := putIntervention(t, e, invID, map[string]any{"task_id": task2, "date": today()})
	if rec.Code != http.StatusOK {
		t.Fatalf("move intervention: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	if _, err := os.Stat(oldCopy); !os.IsNotExist(err) {
		t.Errorf("the copy %s keyed by the old equipment remains after the move", oldCopy)
	}

	// The address is unchanged; the copy is made again at the new path.
	newCopy := sizedCopyPath(baseDir, "small", filepath.Join("equipments", itoa(eq2), "interventions", itoa(invID)), photo.Name)
	assertCopy(t, e, photo.Url, "small", newCopy, 200, 100)
}

// Deleting one of the equipment's photos takes its copies with it (#365).
func TestPhotoSize_DeletedEquipmentPhotoTakesItsCopies(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	rec := uploadEquipmentPhoto(t, e, eqID, "photo.jpg", realJPEG(t, 400, 200))
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT photo: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	photo := decodePutFile(t, rec)
	copy := sizedCopyPath(baseDir, "small", filepath.Join("equipments", itoa(eqID), "photo"), photo.Name)
	assertCopy(t, e, photo.Url, "small", copy, 200, 100)

	if rec := deleteOwnPhoto(e, eqID, photo.Name); rec.Code != http.StatusNoContent {
		t.Fatalf("DELETE photo: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	if _, err := os.Stat(copy); !os.IsNotExist(err) {
		t.Errorf("the deleted photo's copy %s remains", copy)
	}
}
