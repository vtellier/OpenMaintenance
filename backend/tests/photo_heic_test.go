package tests

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"image"
	"image/color"
	"image/gif"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// Issue #363, slice 2: a HEIC photo is accepted on the three photo routes
// (an equipment's, a task's, an intervention's) and converted to a JPEG on
// upload — the type told from the ftyp box, the main picture only, the
// rotation applied exactly once, the name's extension changed to .jpg, the
// mime_type and size the JPEG's (doc/file-storage.md, "HEIC and AVIF
// photos"). JPEG, PNG, WebP, GIF and documents are unchanged. A photo that
// cannot be read is refused, leaving no file and no row.
//
// The test pictures are made by another encoder (x265 through pillow-heif):
// four quadrants — red top left, green top right, blue bottom left, white
// bottom right — 64x48. The rotated one carries its rotation as an EXIF
// orientation 6 in the file's Exif item.

const (
	wantPhotoTypeRefusal = "only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed"
	wantUnreadableReason = "this photo could not be read"
)

func heicQuad(t *testing.T) []byte {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", "x265-quad.heic"))
	if err != nil {
		t.Fatalf("read test picture: %v", err)
	}
	return b
}

func heicQuadRotated(t *testing.T) []byte {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", "x265-quad-rotated.heic"))
	if err != nil {
		t.Fatalf("read test picture: %v", err)
	}
	return b
}

// withMajorBrand answers b with the major brand of its ftyp box rewritten.
func withMajorBrand(t *testing.T, b []byte, brand string) []byte {
	t.Helper()
	if len(b) < 16 || string(b[4:8]) != "ftyp" {
		t.Fatalf("not an ftyp file")
	}
	out := append([]byte{}, b...)
	copy(out[8:12], brand)
	return out
}

// withExifOrientation answers the rotated picture with the orientation tag of
// its Exif item rewritten: the tag lives in the TIFF payload the item carries,
// in the file's byte order.
func withExifOrientation(t *testing.T, b []byte, orientation uint16) []byte {
	t.Helper()
	// The payload header, not the item type name: the last "Exif\0\0".
	i := bytes.LastIndex(b, []byte("Exif\x00\x00"))
	if i < 0 || i+6+26 > len(b) {
		t.Fatalf("no Exif payload found")
	}
	out := append([]byte{}, b...)
	tiff := out[i+6:]
	var order binary.ByteOrder
	switch string(tiff[:2]) {
	case "II":
		order = binary.LittleEndian
	case "MM":
		order = binary.BigEndian
	default:
		t.Fatalf("unknown TIFF byte order %q", tiff[:2])
	}
	ifd := int(order.Uint32(tiff[4:8]))
	count := int(order.Uint16(tiff[ifd:]))
	for e := 0; e < count; e++ {
		entry := tiff[ifd+2+12*e:]
		if order.Uint16(entry[0:2]) != 0x0112 {
			continue
		}
		order.PutUint16(entry[8:10], orientation)
		return out
	}
	t.Fatalf("no orientation tag found")
	return nil
}

// ftypBox builds a bare ftyp box: size, "ftyp", major brand, minor version,
// compatible brands.
func ftypBox(major string, compat ...string) []byte {
	n := 16 + 4*len(compat)
	b := make([]byte, n)
	binary.BigEndian.PutUint32(b, uint32(n))
	copy(b[4:8], "ftyp")
	copy(b[8:12], major)
	for i, c := range compat {
		copy(b[16+4*i:20+4*i], c)
	}
	return b
}

// quadrants are the four colours of the test pictures.
var (
	quadRed   = color.RGBA{255, 0, 0, 255}
	quadGreen = color.RGBA{0, 255, 0, 255}
	quadBlue  = color.RGBA{0, 0, 255, 255}
	quadWhite = color.RGBA{255, 255, 255, 255}
)

// assertJPEGQuadrants decodes b as a JPEG of w x h and checks the colour at
// the centre of each quadrant, within a tolerance (a JPEG is lossy).
func assertJPEGQuadrants(t *testing.T, b []byte, w, h int, tl, tr, bl, br color.RGBA) {
	t.Helper()
	img, format, err := image.Decode(bytes.NewReader(b))
	if err != nil {
		t.Fatalf("decode served image: %v", err)
	}
	if format != "jpeg" {
		t.Errorf("served format = %q, want jpeg", format)
	}
	bounds := img.Bounds()
	if bounds.Dx() != w || bounds.Dy() != h {
		t.Errorf("served size = %dx%d, want %dx%d", bounds.Dx(), bounds.Dy(), w, h)
	}
	pts := map[string]struct {
		x, y int
		want color.RGBA
	}{
		"top left":     {w / 4, h / 4, tl},
		"top right":    {3 * w / 4, h / 4, tr},
		"bottom left":  {w / 4, 3 * h / 4, bl},
		"bottom right": {3 * w / 4, 3 * h / 4, br},
	}
	for name, p := range pts {
		got := color.RGBAModel.Convert(img.At(p.x, p.y)).(color.RGBA)
		for _, c := range []struct {
			name      string
			got, want uint8
		}{{"r", got.R, p.want.R}, {"g", got.G, p.want.G}, {"b", got.B, p.want.B}} {
			d := int(c.got) - int(c.want)
			if d < -40 || d > 40 {
				t.Errorf("%s %s = %d, want %d (±40)", name, c.name, c.got, c.want)
			}
		}
	}
}

// servePhoto gets url and answers its body, failing on a non-200.
func servePhoto(t *testing.T, e *echo.Echo, url string) []byte {
	t.Helper()
	rec := request(e, http.MethodGet, url)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET %s: expected 200, got %d (%s)", url, rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Content-Type"); got != "image/jpeg" {
		t.Errorf("Content-Type = %q, want image/jpeg", got)
	}
	return rec.Body.Bytes()
}

// decodePutFile decodes the File a PUT answers (200, not the 201 of a POST
// upload; the caller has checked the status already).
func decodePutFile(t *testing.T, rec *httptest.ResponseRecorder) generated.FileInfo {
	t.Helper()
	var f generated.FileInfo
	if err := json.Unmarshal(rec.Body.Bytes(), &f); err != nil {
		t.Fatalf("decode PUT response: %v", err)
	}
	return f
}

// TestEquipmentPhoto_HEICConvertedToJPEG: a HEIC uploaded as an equipment's
// photo is stored as a JPEG — the answer's original_name keeps the name with
// its extension changed to .jpg, its mime_type and size are the JPEG's, and
// the served photo is the picture, upright, in every size asked for.
func TestEquipmentPhoto_HEICConvertedToJPEG(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)
	heic := heicQuad(t)

	rec := uploadEquipmentPhoto(t, e, id, "IMG_0042.HEIC", heic)
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT photo: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	created := decodePutFile(t, rec)
	if created.OriginalName != "IMG_0042.jpg" {
		t.Errorf("original_name = %q, want IMG_0042.jpg", created.OriginalName)
	}
	if created.MimeType != "image/jpeg" {
		t.Errorf("mime_type = %q, want image/jpeg", created.MimeType)
	}
	if filepath.Ext(created.Name) != ".jpg" {
		t.Errorf("stored name %q should carry a .jpg extension", created.Name)
	}
	if created.Size <= 0 || created.Size == int64(len(heic)) {
		t.Errorf("size = %d, want the JPEG's size, not the HEIC's %d", created.Size, len(heic))
	}
	if n := equipmentPhotoRows(t, h, id); n != 1 {
		t.Fatalf("equipment_photos has %d rows, want 1", n)
	}
	if entries, _ := os.ReadDir(equipmentPhotoDir(baseDir, id)); len(entries) != 1 {
		t.Fatalf("expected 1 file under the equipment's photo directory, got %d", len(entries))
	}

	// The served photo is the JPEG of the picture, the right way up.
	served := servePhoto(t, e, created.Url)
	if servedSize := int64(len(served)); servedSize != created.Size {
		t.Errorf("served %d bytes, answer said size %d", servedSize, created.Size)
	}
	assertJPEGQuadrants(t, served, 64, 48, quadRed, quadGreen, quadBlue, quadWhite)

	// The sizes answer too: the photo is already smaller than both copies,
	// so the original JPEG is served.
	for _, size := range []string{"small", "medium"} {
		rec := request(e, http.MethodGet, created.Url+"?size="+size)
		if rec.Code != http.StatusOK {
			t.Errorf("GET ?size=%s: expected 200, got %d (%s)", size, rec.Code, rec.Body.String())
		}
		if got := rec.Header().Get("Content-Type"); got != "image/jpeg" {
			t.Errorf("?size=%s Content-Type = %q, want image/jpeg", size, got)
		}
	}
}

// A HEIC named .jpg is accepted all the same: the type is told from the
// content, never from the name.
func TestEquipmentPhoto_HEICNamedJPG(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	rec := uploadEquipmentPhoto(t, e, id, "photo.jpg", heicQuad(t))
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT photo: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	created := decodePutFile(t, rec)
	if created.MimeType != "image/jpeg" {
		t.Errorf("mime_type = %q, want image/jpeg", created.MimeType)
	}
	assertJPEGQuadrants(t, servePhoto(t, e, created.Url), 64, 48, quadRed, quadGreen, quadBlue, quadWhite)
}

// A HEIC whose major brand is the generic mif1, its compatible brands naming
// heic, is accepted: the type is told from the compatible brands when the
// major one is generic.
func TestEquipmentPhoto_HEICGenericMajorBrand(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	rec := uploadEquipmentPhoto(t, e, id, "generic.heic", withMajorBrand(t, heicQuad(t), "mif1"))
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT photo: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	created := decodePutFile(t, rec)
	assertJPEGQuadrants(t, servePhoto(t, e, created.Url), 64, 48, quadRed, quadGreen, quadBlue, quadWhite)
}

// The rotation the file carries is applied exactly once: the stored JPEG is
// upright and carries no orientation of its own, so the small copies and a
// download stay upright too.
func TestEquipmentPhoto_HEICRotated(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	rec := uploadEquipmentPhoto(t, e, id, "rotated.heic", heicQuadRotated(t))
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT photo: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	created := decodePutFile(t, rec)
	served := servePhoto(t, e, created.Url)
	// Orientation 6 turns the stored 64x48 picture 90° clockwise: 48x64,
	// blue top left, red top right, white bottom left, green bottom right.
	assertJPEGQuadrants(t, served, 48, 64, quadBlue, quadRed, quadWhite, quadGreen)
	if bytes.Contains(served, []byte("Exif")) {
		t.Errorf("the stored JPEG still carries an Exif segment: the rotation would be applied again")
	}
}

// A mirrored photo (EXIF orientation 2, no irot or imir box to override it)
// comes out mirrored exactly once.
func TestEquipmentPhoto_HEICMirrored(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	mirrored := withExifOrientation(t, heicTestFile(t, "exif6-only.heic"), 2)
	rec := uploadEquipmentPhoto(t, e, id, "mirrored.heic", mirrored)
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT photo: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	created := decodePutFile(t, rec)
	// Mirrored horizontally: green top left, red top right, white bottom
	// left, blue bottom right, the size unchanged.
	assertJPEGQuadrants(t, servePhoto(t, e, created.Url), 64, 48, quadGreen, quadRed, quadWhite, quadBlue)
}

// A task's photo route converts a HEIC the same way.
func TestTaskPhoto_HEICConvertedToJPEG(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)

	rec := uploadTaskPhoto(t, e, taskID, "quad.heic", heicQuad(t))
	if rec.Code != http.StatusCreated {
		t.Fatalf("upload: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
	created := decodeFile(t, rec)
	if created.OriginalName != "quad.jpg" || created.MimeType != "image/jpeg" {
		t.Errorf("created = %+v, want quad.jpg, image/jpeg", created)
	}
	if filepath.Ext(created.Name) != ".jpg" {
		t.Errorf("stored name %q should carry a .jpg extension", created.Name)
	}
	listed := listTaskPhotos(t, e, taskID)
	if len(listed) != 1 || listed[0].OriginalName != "quad.jpg" || listed[0].MimeType != "image/jpeg" {
		t.Errorf("listed = %+v, want one quad.jpg image/jpeg", listed)
	}
	assertJPEGQuadrants(t, servePhoto(t, e, created.Url), 64, 48, quadRed, quadGreen, quadBlue, quadWhite)
	if n := countFiles(t, taskPhotoDir(baseDir, eqID, taskID)); n != 1 {
		t.Errorf("%d files in the task's photo directory, want 1", n)
	}
}

// An intervention's photo route converts a HEIC the same way, keeps its
// upload_key, and "Use as the equipment's photo" copies the converted photo.
func TestInterventionPhoto_HEICConvertedToJPEG(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)

	rec := uploadPhotoWithKey(t, e, invID, "quad.heic", heicQuad(t), "key-heic-1")
	if rec.Code != http.StatusCreated {
		t.Fatalf("upload: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
	created := decodeFile(t, rec)
	if created.OriginalName != "quad.jpg" || created.MimeType != "image/jpeg" {
		t.Errorf("created = %+v, want quad.jpg, image/jpeg", created)
	}
	if created.UploadKey == nil || *created.UploadKey != "key-heic-1" {
		t.Errorf("upload_key = %v, want key-heic-1", created.UploadKey)
	}
	served := servePhoto(t, e, created.Url)
	assertJPEGQuadrants(t, served, 64, 48, quadRed, quadGreen, quadBlue, quadWhite)

	// Use as the equipment's photo copies the converted photo.
	copied := mustPutEquipmentPhotoFrom(t, e, eqID, created.Url)
	if copied.OriginalName != "quad.jpg" || copied.MimeType != "image/jpeg" {
		t.Errorf("copied = %+v, want quad.jpg, image/jpeg", copied)
	}
	if rec := request(e, http.MethodGet, copied.Url); rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), served) {
		t.Errorf("serving the copy: got %d, %d bytes, want 200, the same %d", rec.Code, rec.Body.Len(), len(served))
	}
	if n := countFiles(t, interventionPhotoDir(baseDir, eqID, invID)); n != 1 {
		t.Errorf("%d files in the intervention's photo directory, want 1", n)
	}
}

// A truncated HEIC is refused with the reason a photo that cannot be read
// gets, and leaves no file and no row behind.
func TestEquipmentPhoto_HEICTruncatedRefused(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)
	heic := heicQuad(t)

	rec := uploadEquipmentPhoto(t, e, id, "truncated.heic", heic[:200])
	if rec.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("PUT photo: expected 415, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), wantUnreadableReason) {
		t.Errorf("reason = %s, want it to contain %q", rec.Body.String(), wantUnreadableReason)
	}
	if n := equipmentPhotoRows(t, h, id); n != 0 {
		t.Errorf("equipment_photos has %d rows after the refusal, want 0", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 0 {
		t.Errorf("%d files remain after the refusal, want 0", n)
	}
}

// Random bytes behind a valid ftyp box are refused the same way.
func TestEquipmentPhoto_HEICGarbageBehindFTYPRefused(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)
	heic := heicQuad(t)

	garbage := append(append([]byte{}, heic[:28]...), []byte("not a HEVC stream at all")...)
	rec := uploadEquipmentPhoto(t, e, id, "garbage.heic", garbage)
	if rec.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("PUT photo: expected 415, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), wantUnreadableReason) {
		t.Errorf("reason = %s, want it to contain %q", rec.Body.String(), wantUnreadableReason)
	}
	if n := equipmentPhotoRows(t, h, id); n != 0 {
		t.Errorf("equipment_photos has %d rows after the refusal, want 0", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 0 {
		t.Errorf("%d files remain after the refusal, want 0", n)
	}
}

// A refused upload on an intervention's route leaves no row and no file.
func TestInterventionPhoto_HEICRefusedLeavesNothing(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)
	heic := heicQuad(t)

	rec := uploadPhoto(t, e, invID, "truncated.heic", heic[:200])
	if rec.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("upload: expected 415, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), wantUnreadableReason) {
		t.Errorf("reason = %s, want it to contain %q", rec.Body.String(), wantUnreadableReason)
	}
	if n := countRows(t, h, `SELECT COUNT(*) FROM intervention_files WHERE intervention_id = ?`, invID); n != 0 {
		t.Errorf("intervention_files has %d rows after the refusal, want 0", n)
	}
	if n := countFiles(t, interventionPhotoDir(baseDir, eqID, invID)); n != 0 {
		t.Errorf("%d files remain after the refusal, want 0", n)
	}
}

// A refused HEIC keeps the equipment's previous photo.
func TestEquipmentPhoto_RefusedHEICfKeepsPreviousPhoto(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)
	previous := mustPutEquipmentPhoto(t, e, id, "previous.png")
	heic := heicQuad(t)

	rec := uploadEquipmentPhoto(t, e, id, "broken.heic", heic[:200])
	if rec.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("PUT photo: expected 415, got %d (%s)", rec.Code, rec.Body.String())
	}
	if n := equipmentPhotoRows(t, h, id); n != 1 {
		t.Errorf("equipment_photos has %d rows after the refusal, want 1", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 1 {
		t.Errorf("%d files remain after the refusal, want 1", n)
	}
	if rec := request(e, http.MethodGet, previous.Url); rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), pngBytes) {
		t.Errorf("the previous photo is gone or changed: got %d, %d bytes", rec.Code, rec.Body.Len())
	}
}

// An MP4 video is still refused, with the new reason.
func TestEquipmentPhoto_MP4Refused(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)

	mp4 := append(ftypBox("isom", "isom", "mp42"), []byte("not a photo")...)
	rec := uploadEquipmentPhoto(t, e, id, "video.mp4", mp4)
	if rec.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("PUT photo: expected 415, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), wantPhotoTypeRefusal) {
		t.Errorf("reason = %s, want it to contain %q", rec.Body.String(), wantPhotoTypeRefusal)
	}
	if n := equipmentPhotoRows(t, h, id); n != 0 {
		t.Errorf("equipment_photos has %d rows after the refusal, want 0", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 0 {
		t.Errorf("%d files remain after the refusal, want 0", n)
	}
}

// A HEIF file coded with neither HEVC nor AV1 is refused.
func TestEquipmentPhoto_HEIFCodedNeitherHEVCNorAV1Refused(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)

	// Generic major brand, compatible brands naming no HEVC and no AV1 brand.
	heif := append(ftypBox("mif1", "mif1", "avc1"), []byte("not a photo")...)
	rec := uploadEquipmentPhoto(t, e, id, "avc.heic", heif)
	if rec.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("PUT photo: expected 415, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), wantPhotoTypeRefusal) {
		t.Errorf("reason = %s, want it to contain %q", rec.Body.String(), wantPhotoTypeRefusal)
	}
	if n := equipmentPhotoRows(t, h, id); n != 0 {
		t.Errorf("equipment_photos has %d rows after the refusal, want 0", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 0 {
		t.Errorf("%d files remain after the refusal, want 0", n)
	}
}

// A HEIC added as a document stays exactly as it is: documents are never
// converted.
func TestDocument_HEICKeptByteForByte(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)
	heic := heicQuad(t)

	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	part, err := w.CreateFormFile("file", "picture.heic")
	if err != nil {
		t.Fatalf("CreateFormFile: %v", err)
	}
	part.Write(heic)
	w.Close()

	req := httptest.NewRequest(http.MethodPost, "/api/equipments/"+itoa(id)+"/files", &body)
	req.Header.Set(echo.HeaderContentType, w.FormDataContentType())
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("upload document: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
	created := decodeFile(t, rec)
	if created.OriginalName != "picture.heic" {
		t.Errorf("original_name = %q, want picture.heic", created.OriginalName)
	}
	rec = request(e, http.MethodGet, created.Url)
	if rec.Code != http.StatusOK {
		t.Fatalf("serve document: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !bytes.Equal(rec.Body.Bytes(), heic) {
		t.Errorf("served %d bytes, want the %d uploaded, unchanged", rec.Body.Len(), len(heic))
	}
}

// JPEG, PNG, WebP and GIF photos are still stored byte for byte.
func TestTaskPhoto_OtherTypesKeptByteForByte(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)

	var gifBuf bytes.Buffer
	if err := gif.Encode(&gifBuf, realImage(8, 8), nil); err != nil {
		t.Fatalf("encode gif: %v", err)
	}
	// A blob whose leading bytes sniff as image/webp; allowed types are
	// stored as they are, never decoded on upload.
	webp := []byte("RIFF\x24\x00\x00\x00WEBPVP8 rest")

	for _, tc := range []struct {
		name string
		b    []byte
	}{
		{"photo.jpg", realJPEG(t, 8, 8)},
		{"photo.png", realPNG(t, 8, 8)},
		{"photo.gif", gifBuf.Bytes()},
		{"photo.webp", webp},
	} {
		rec := uploadTaskPhoto(t, e, taskID, tc.name, tc.b)
		if rec.Code != http.StatusCreated {
			t.Errorf("%s: expected 201, got %d (%s)", tc.name, rec.Code, rec.Body.String())
			continue
		}
		created := decodeFile(t, rec)
		rec = request(e, http.MethodGet, created.Url)
		if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), tc.b) {
			t.Errorf("%s: served %d bytes, want the %d uploaded, unchanged", tc.name, rec.Body.Len(), len(tc.b))
		}
	}
}
