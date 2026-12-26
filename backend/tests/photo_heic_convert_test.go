package tests

import (
	"bytes"
	"image"
	"image/color"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
)

// Issue #363, slice 3 (doc/file-storage.md, "HEIC and AVIF photos"; ADR
// 0016): the HEIF boxes are the authority for the geometry — clap, irot and
// imir are applied exactly once, and an EXIF orientation is only a fallback
// when the file carries no irot or imir; the colour the file declares
// (matrix, range, Display P3 by colour codes or ICC profile, bit depth,
// alpha) is converted to the JPEG's full-range BT.601 8-bit, transparency
// composited on white; grids of tiles are stitched; and the limits are read
// from the header before decoding — 50 megapixels, 10 MB, and a bound on the
// tiles of a grid.
//
// The test pictures are made by another encoder (x265 through pillow-heif).
// The quadrant pictures are 64x48 once their clean aperture is applied —
// red top left, green top right, blue bottom left, white bottom right. The
// colour pictures are 128x48, eight patches of 32x24 in reading order.

const (
	wantTooManyPixelsReason = "the photo has more than 50 megapixels"
	wantFileTooLargeReason  = "file exceeds the 10 MB limit"
)

// heicTestFile reads one of the slice-3 test pictures.
func heicTestFile(t *testing.T, name string) []byte {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", name))
	if err != nil {
		t.Fatalf("read test picture %s: %v", name, err)
	}
	return b
}

// heicOldColors are the eight patch colours of the colour pictures that must
// come out unchanged (limited range, BT.709, BT.2020, HDR transfer, 10 bits,
// grid): the conversion must give their colours back.
var heicOldColors = []color.RGBA{
	{255, 0, 0, 255}, {0, 255, 0, 255}, {0, 0, 255, 255}, {255, 255, 255, 255},
	{255, 128, 0, 255}, {0, 128, 128, 255}, {128, 0, 128, 255}, {128, 128, 128, 255},
}

// heicP3Colors are the eight patch colours the Display P3 pictures carry, as
// their samples decode to before any conversion.
var heicP3Colors = []color.RGBA{
	{255, 0, 0, 255}, {0, 255, 0, 255}, {0, 0, 255, 255}, {255, 255, 255, 255},
	{128, 255, 0, 255}, {128, 255, 255, 255}, {255, 255, 128, 255}, {64, 192, 128, 255},
}

// heicP3Expected is what the Display P3 patches must become in the JPEG:
// converted to sRGB.
var heicP3Expected = []color.RGBA{
	{255, 0, 0, 255}, {0, 255, 0, 255}, {0, 0, 255, 255}, {255, 255, 255, 255},
	{56, 255, 0, 255}, {56, 255, 255, 255}, {255, 255, 104, 255}, {0, 195, 122, 255},
}

// assertPatches decodes b as a JPEG of w x h and checks the colour at the
// centre of each of the cols x rows patches, within tol (a JPEG is lossy).
func assertPatches(t *testing.T, b []byte, w, h, cols, rows int, wants []color.RGBA, tol int) {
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
		t.Fatalf("served size = %dx%d, want %dx%d", bounds.Dx(), bounds.Dy(), w, h)
	}
	pw, ph := w/cols, h/rows
	for i, want := range wants {
		x := (i%cols)*pw + pw/2
		y := (i/cols)*ph + ph/2
		got := color.RGBAModel.Convert(img.At(x, y)).(color.RGBA)
		for _, c := range []struct {
			name      string
			got, want uint8
		}{{"r", got.R, want.R}, {"g", got.G, want.G}, {"b", got.B, want.B}} {
			d := int(c.got) - int(c.want)
			if d < -tol || d > tol {
				t.Errorf("patch %d at (%d,%d) %s = %d, want %d (±%d)", i, x, y, c.name, c.got, c.want, tol)
			}
		}
	}
}

// putHEIC uploads data as the equipment's photo, expects it accepted, and
// answers the served JPEG.
func putHEIC(t *testing.T, e *echo.Echo, id int, name string, data []byte) []byte {
	t.Helper()
	rec := uploadEquipmentPhoto(t, e, id, name, data)
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT photo %s: expected 200, got %d (%s)", name, rec.Code, rec.Body.String())
	}
	created := decodePutFile(t, rec)
	return servePhoto(t, e, created.Url)
}

// putHEICRefused uploads data as the equipment's photo and expects it
// refused with status and a reason containing wantReason.
func putHEICRefused(t *testing.T, e *echo.Echo, id int, name string, data []byte, status int, wantReason string) {
	t.Helper()
	rec := uploadEquipmentPhoto(t, e, id, name, data)
	if rec.Code != status {
		t.Fatalf("PUT photo %s: expected %d, got %d (%s)", name, status, rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), wantReason) {
		t.Errorf("PUT photo %s: reason = %s, want it to contain %q", name, rec.Body.String(), wantReason)
	}
}

// TestEquipmentPhoto_HEICIrotAngles: the irot box turns the picture — angle
// 1 is 90° counter-clockwise, 2 is 180°, 3 is 90° clockwise — where slice 2
// applied only an EXIF orientation and left these upright.
func TestEquipmentPhoto_HEICIrotAngles(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	for _, tc := range []struct {
		file   string
		w, h   int
		tl, tr color.RGBA
		bl, br color.RGBA
	}{
		{"irot1.heic", 48, 64, quadGreen, quadWhite, quadRed, quadBlue},
		{"irot2.heic", 64, 48, quadWhite, quadBlue, quadGreen, quadRed},
		{"irot3.heic", 48, 64, quadBlue, quadRed, quadWhite, quadGreen},
	} {
		served := putHEIC(t, e, id, tc.file, heicTestFile(t, tc.file))
		assertJPEGQuadrants(t, served, tc.w, tc.h, tc.tl, tc.tr, tc.bl, tc.br)
	}
}

// TestEquipmentPhoto_HEICImirAxes: the imir box mirrors the picture — axis 0
// top-bottom, axis 1 left-right.
func TestEquipmentPhoto_HEICImirAxes(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	for _, tc := range []struct {
		file   string
		tl, tr color.RGBA
		bl, br color.RGBA
	}{
		{"imir0.heic", quadBlue, quadWhite, quadRed, quadGreen},
		{"imir1.heic", quadGreen, quadRed, quadWhite, quadBlue},
	} {
		served := putHEIC(t, e, id, tc.file, heicTestFile(t, tc.file))
		assertJPEGQuadrants(t, served, 64, 48, tc.tl, tc.tr, tc.bl, tc.br)
	}
}

// TestEquipmentPhoto_HEICIrotImirCompose: irot then imir, in the order MIAF
// defines.
func TestEquipmentPhoto_HEICIrotImirCompose(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "irot3-imir0.heic", heicTestFile(t, "irot3-imir0.heic"))
	assertJPEGQuadrants(t, served, 48, 64, quadWhite, quadGreen, quadBlue, quadRed)
}

// TestEquipmentPhoto_HEICBoxesBeatExif: a file that carries both an irot box
// and an EXIF orientation is turned by the box only — the two must not add
// up. Here the box says 90° clockwise and the EXIF orientation, patched to
// 2, says mirrored: the box wins.
func TestEquipmentPhoto_HEICBoxesBeatExif(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	conflicted := withExifOrientation(t, heicQuadRotated(t), 2)
	served := putHEIC(t, e, id, "conflicted.heic", conflicted)
	// The irot box's 90° clockwise, not the EXIF orientation's mirror.
	assertJPEGQuadrants(t, served, 48, 64, quadBlue, quadRed, quadWhite, quadGreen)
}

// TestEquipmentPhoto_HEICExifFallback: a file with no irot and no imir box
// falls back to its EXIF orientation, as slice 2 did.
func TestEquipmentPhoto_HEICExifFallback(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "exif6.heic", heicTestFile(t, "exif6-only.heic"))
	// EXIF orientation 6 turns the stored 64x48 picture 90° clockwise.
	assertJPEGQuadrants(t, served, 48, 64, quadBlue, quadRed, quadWhite, quadGreen)
}

// TestEquipmentPhoto_HEICClapOffGrid: a clean aperture that does not fall on
// the chroma grid is applied too — the decoder library leaves it to the
// caller. The picture is 64x64 coded, the aperture 62x48 at (1,0).
func TestEquipmentPhoto_HEICClapOffGrid(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "clap.heic", heicTestFile(t, "clap-offgrid.heic"))
	img, _, err := image.Decode(bytes.NewReader(served))
	if err != nil {
		t.Fatalf("decode served image: %v", err)
	}
	if b := img.Bounds(); b.Dx() != 62 || b.Dy() != 48 {
		t.Fatalf("served size = %dx%d, want 62x48", b.Dx(), b.Dy())
	}
	for _, p := range []struct {
		x, y int
		want color.RGBA
	}{{5, 5, quadRed}, {55, 5, quadGreen}, {5, 40, quadBlue}, {55, 40, quadWhite}} {
		got := color.RGBAModel.Convert(img.At(p.x, p.y)).(color.RGBA)
		for _, c := range []struct {
			name      string
			got, want uint8
		}{{"r", got.R, p.want.R}, {"g", got.G, p.want.G}, {"b", got.B, p.want.B}} {
			d := int(c.got) - int(c.want)
			if d < -40 || d > 40 {
				t.Errorf("at (%d,%d) %s = %d, want %d (±40)", p.x, p.y, c.name, c.got, c.want)
			}
		}
	}
}

// TestEquipmentPhoto_HEICLimitedRange: a file that declares limited range
// keeps its colours — the samples are expanded to the JPEG's full range
// rather than read as full range.
func TestEquipmentPhoto_HEICLimitedRange(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "limited.heic", heicTestFile(t, "limited.heic"))
	assertPatches(t, served, 128, 48, 4, 2, heicOldColors, 6)
}

// TestEquipmentPhoto_HEICMatrixBT709: a file coded with the BT.709 matrix
// keeps its colours — the samples are converted to the JPEG's BT.601.
func TestEquipmentPhoto_HEICMatrixBT709(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "bt709.heic", heicTestFile(t, "bt709.heic"))
	assertPatches(t, served, 128, 48, 4, 2, heicOldColors, 6)
}

// TestEquipmentPhoto_HEICMatrixBT2020: same for the BT.2020 matrix.
func TestEquipmentPhoto_HEICMatrixBT2020(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "bt2020.heic", heicTestFile(t, "bt2020.heic"))
	assertPatches(t, served, 128, 48, 4, 2, heicOldColors, 6)
}

// TestEquipmentPhoto_HEICDisplayP3Nclx: Display P3 declared by the colour
// codes is converted to sRGB.
func TestEquipmentPhoto_HEICDisplayP3Nclx(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "p3.heic", heicTestFile(t, "p3-nclx.heic"))
	assertPatches(t, served, 128, 48, 4, 2, heicP3Expected, 8)
}

// TestEquipmentPhoto_HEICDisplayP3ICC: Display P3 declared by an ICC profile
// is converted to sRGB too, and the profile itself is not kept in the JPEG.
func TestEquipmentPhoto_HEICDisplayP3ICC(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "p3icc.heic", heicTestFile(t, "p3-icc.heic"))
	assertPatches(t, served, 128, 48, 4, 2, heicP3Expected, 8)
	if bytes.Contains(served, []byte("ICC_PROFILE")) {
		t.Errorf("the stored JPEG still carries an ICC profile")
	}
}

// TestEquipmentPhoto_HEICSRGBICCReadAsSRGB: any profile that is not Display
// P3 is read as sRGB — no conversion happens.
func TestEquipmentPhoto_HEICSRGBICCReadAsSRGB(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "srgb.heic", heicTestFile(t, "srgb-icc.heic"))
	assertPatches(t, served, 128, 48, 4, 2, heicP3Colors, 6)
}

// TestEquipmentPhoto_HEICHDRTransferIgnored: an HDR transfer code is not
// undone — the samples are read as they are, so an SDR picture that declares
// one keeps its colours.
func TestEquipmentPhoto_HEICHDRTransferIgnored(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "hdr.heic", heicTestFile(t, "hdr-pq.heic"))
	assertPatches(t, served, 128, 48, 4, 2, heicOldColors, 6)
}

// TestEquipmentPhoto_HEICTenBitReduced: more than 8 bits is reduced to the
// JPEG's 8, keeping the colours.
func TestEquipmentPhoto_HEICTenBitReduced(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "tenbit.heic", heicTestFile(t, "tenbit.heic"))
	assertPatches(t, served, 128, 48, 4, 2, heicOldColors, 6)
}

// TestEquipmentPhoto_HEICAlphaOnWhite: transparency is composited on white,
// not dropped to black.
func TestEquipmentPhoto_HEICAlphaOnWhite(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "alpha.heic", heicTestFile(t, "x265-alpha.heic"))
	// The top left quadrant is fully transparent: white once composited.
	assertJPEGQuadrants(t, served, 64, 48, quadWhite, quadGreen, quadBlue, quadWhite)
}

// TestEquipmentPhoto_HEICGrid: a grid of tiles is stitched into one picture.
func TestEquipmentPhoto_HEICGrid(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "grid.heic", heicTestFile(t, "grid.heic"))
	assertPatches(t, served, 256, 192, 4, 2, heicOldColors, 6)
}

// TestEquipmentPhoto_HEICGridRotated: a grid's irot box turns the stitched
// picture.
func TestEquipmentPhoto_HEICGridRotated(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "grid-irot3.heic", heicTestFile(t, "grid-irot3.heic"))
	img, _, err := image.Decode(bytes.NewReader(served))
	if err != nil {
		t.Fatalf("decode served image: %v", err)
	}
	if b := img.Bounds(); b.Dx() != 192 || b.Dy() != 256 {
		t.Fatalf("served size = %dx%d, want 192x256", b.Dx(), b.Dy())
	}
	for _, p := range []struct {
		x, y int
		want color.RGBA
	}{
		{48, 64, color.RGBA{0, 128, 128, 255}},
		{144, 64, quadGreen},
		{48, 192, color.RGBA{128, 128, 128, 255}},
		{144, 192, quadWhite},
		{96, 128, quadBlue},
	} {
		got := color.RGBAModel.Convert(img.At(p.x, p.y)).(color.RGBA)
		for _, c := range []struct {
			name      string
			got, want uint8
		}{{"r", got.R, p.want.R}, {"g", got.G, p.want.G}, {"b", got.B, p.want.B}} {
			d := int(c.got) - int(c.want)
			if d < -40 || d > 40 {
				t.Errorf("at (%d,%d) %s = %d, want %d (±40)", p.x, p.y, c.name, c.got, c.want)
			}
		}
	}
}

// TestEquipmentPhoto_HEICGridTooManyTiles: a grid whose tile count is
// unbounded work is refused as unreadable rather than decoded.
func TestEquipmentPhoto_HEICGridTooManyTiles(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)

	putHEICRefused(t, e, id, "many.heic", heicTestFile(t, "grid-many4.heic"),
		http.StatusUnsupportedMediaType, wantUnreadableReason)
	if n := equipmentPhotoRows(t, h, id); n != 0 {
		t.Errorf("equipment_photos has %d rows after the refusal, want 0", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 0 {
		t.Errorf("%d files remain after the refusal, want 0", n)
	}
}

// TestEquipmentPhoto_HEICOver50MP: the pixel count is read from the header
// before decoding, and a photo over 50 megapixels is refused with 413.
func TestEquipmentPhoto_HEICOver50MP(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)

	for _, file := range []string{"over50mp.heic", "over50mp-1px.heic"} {
		putHEICRefused(t, e, id, file, heicTestFile(t, file),
			http.StatusRequestEntityTooLarge, wantTooManyPixelsReason)
	}
	if n := equipmentPhotoRows(t, h, id); n != 0 {
		t.Errorf("equipment_photos has %d rows after the refusals, want 0", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 0 {
		t.Errorf("%d files remain after the refusals, want 0", n)
	}
}

// TestEquipmentPhoto_HEICExact50MPAccepted: exactly 50 megapixels is inside
// the limit — the boundary is not off by one.
func TestEquipmentPhoto_HEICExact50MPAccepted(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	// The header declares 10000x5000; the coded picture is 64x64, which is
	// what comes out.
	served := putHEIC(t, e, id, "exact.heic", heicTestFile(t, "exact50mp.heic"))
	img, _, err := image.Decode(bytes.NewReader(served))
	if err != nil {
		t.Fatalf("decode served image: %v", err)
	}
	if b := img.Bounds(); b.Dx() != 64 || b.Dy() != 64 {
		t.Errorf("served size = %dx%d, want 64x64", b.Dx(), b.Dy())
	}
}

// TestEquipmentPhoto_HEICOver10MB: the uploaded file is capped at 10 MB,
// padding behind a valid picture included.
func TestEquipmentPhoto_HEICOver10MB(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)

	pad := make([]byte, (10<<20)+(512<<10)-len(heicQuad(t)))
	over := append(heicQuad(t), pad...)
	putHEICRefused(t, e, id, "over.heic", over,
		http.StatusRequestEntityTooLarge, wantFileTooLargeReason)
	if n := equipmentPhotoRows(t, h, id); n != 0 {
		t.Errorf("equipment_photos has %d rows after the refusal, want 0", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 0 {
		t.Errorf("%d files remain after the refusal, want 0", n)
	}
}
