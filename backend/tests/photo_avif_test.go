package tests

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"net/http"
	"testing"
)

// Issue #363 (doc/file-storage.md, "HEIC and AVIF photos"; ADR 0016): an AVIF
// photo is accepted on the three photo routes and converted to a JPEG under
// the same rules as a HEIC one.
//
// The test pictures are made by other encoders: libavif through Pillow, and
// libaom through ffmpeg. The quadrant pictures are 64x48 — red top left,
// green top right, blue bottom left, white bottom right — and the colour
// pictures 128x48, eight patches of 32x24 in reading order.

func TestPhotoRoutes_AVIFConvertedToJPEG(t *testing.T) {
	e, h, _ := newTestServer(t)
	eqID := seedEquipment(t, h)
	taskID := seedTask(t, h, eqID)
	invID := seedIntervention(t, h, eqID, taskID)
	avif := heicTestFile(t, "av-quad.avif")

	rec := uploadEquipmentPhoto(t, e, eqID, "saved.AVIF", avif)
	if rec.Code != http.StatusOK {
		t.Fatalf("equipment: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	equipment := decodePutFile(t, rec)
	rec = uploadTaskPhoto(t, e, taskID, "saved.avif", avif)
	if rec.Code != http.StatusCreated {
		t.Fatalf("task: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
	task := decodeFile(t, rec)
	rec = uploadPhotoWithKey(t, e, invID, "saved.jpg", avif, "key-avif-1")
	if rec.Code != http.StatusCreated {
		t.Fatalf("intervention: expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}
	intervention := decodeFile(t, rec)
	if intervention.UploadKey == nil || *intervention.UploadKey != "key-avif-1" {
		t.Errorf("upload_key = %v, want key-avif-1", intervention.UploadKey)
	}

	for _, f := range []struct{ name, mime, url string }{
		{equipment.OriginalName, equipment.MimeType, equipment.Url},
		{task.OriginalName, task.MimeType, task.Url},
		{intervention.OriginalName, intervention.MimeType, intervention.Url},
	} {
		if f.name != "saved.jpg" || f.mime != "image/jpeg" {
			t.Errorf("answered %q %q, want saved.jpg image/jpeg", f.name, f.mime)
		}
		assertJPEGQuadrants(t, servePhoto(t, e, f.url), 64, 48, quadRed, quadGreen, quadBlue, quadWhite)
		for _, size := range []string{"small", "medium"} {
			assertJPEGQuadrants(t, servePhoto(t, e, f.url+"?size="+size), 64, 48, quadRed, quadGreen, quadBlue, quadWhite)
		}
	}
}

// The rotation and the mirroring are the file's irot and imir boxes, applied
// once; 4:4:4, a generic major brand and the first picture of an animation
// come out the same way.
func TestEquipmentPhoto_AVIFGeometryAndBrands(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	for _, tc := range []struct {
		name           string
		data           []byte
		w, h           int
		tl, tr, bl, br color.RGBA
	}{
		{"rotated", heicTestFile(t, "av-quad-exif6.avif"), 48, 64, quadBlue, quadRed, quadWhite, quadGreen},
		{"mirrored", heicTestFile(t, "av-quad-exif2.avif"), 64, 48, quadGreen, quadRed, quadWhite, quadBlue},
		{"transposed", heicTestFile(t, "av-quad-exif5.avif"), 48, 64, quadRed, quadBlue, quadGreen, quadWhite},
		{"4:4:4", heicTestFile(t, "av-quad-444.avif"), 64, 48, quadRed, quadGreen, quadBlue, quadWhite},
		{"generic brand", withMajorBrand(t, heicTestFile(t, "av-quad.avif"), "mif1"), 64, 48, quadRed, quadGreen, quadBlue, quadWhite},
		{"animation", heicTestFile(t, "av-anim.avif"), 64, 48, quadRed, quadGreen, quadBlue, quadWhite},
		{"transparency", heicTestFile(t, "av-alpha.avif"), 64, 48, quadWhite, quadGreen, quadBlue, quadWhite},
	} {
		t.Log(tc.name)
		served := putHEIC(t, e, id, "photo.avif", tc.data)
		assertJPEGQuadrants(t, served, tc.w, tc.h, tc.tl, tc.tr, tc.bl, tc.br)
	}
}

func TestEquipmentPhoto_AVIFColours(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	for _, tc := range []struct {
		file string
		want []color.RGBA
		tol  int
	}{
		{"av-bt709.avif", heicOldColors, 20},
		{"av-tenbit.avif", heicOldColors, 22},
		{"av-identity.avif", heicOldColors, 6},
		{"av-p3-nclx.avif", heicP3Expected, 10},
		{"av-p3-icc.avif", heicP3Expected, 10},
	} {
		t.Log(tc.file)
		served := putHEIC(t, e, id, tc.file, heicTestFile(t, tc.file))
		assertPatches(t, served, 128, 48, 4, 2, tc.want, tc.tol)
	}

	served := putHEIC(t, e, id, "grey.avif", heicTestFile(t, "av-mono.avif"))
	dark, light := color.RGBA{50, 50, 50, 255}, color.RGBA{200, 200, 200, 255}
	assertJPEGQuadrants(t, served, 64, 48, dark, light, dark, light)
}

// avifGrid builds a 2x2 grid of the four 64x64 tiles av-tile0..3, cropped to
// 120x90.
func avifGrid(t *testing.T) []byte {
	t.Helper()
	var config []byte
	var tiles [][]byte
	for _, name := range []string{"av-tile0.avif", "av-tile1.avif", "av-tile2.avif", "av-tile3.avif"} {
		c, data := onePicture(t, heicTestFile(t, name), "av1C")
		config = c
		tiles = append(tiles, data)
	}
	grid := append([]byte{0, 0, 1, 1}, append(be16(120), be16(90)...)...)
	items := append(tiles, grid)

	ftyp := box("ftyp", []byte("avif"), be32(0), []byte("mif1avif"))
	meta := func(at int) []byte {
		iloc := append(be32(0), 0x44, 0x00)
		iloc = append(iloc, be16(len(items))...)
		infes := [][]byte{be32(0), be16(len(items))}
		ipma := [][]byte{be32(0), be32(len(items))}
		var dimg []byte
		for i, data := range items {
			id := i + 1
			iloc = append(iloc, be16(id)...)
			iloc = append(iloc, be16(0)...)
			iloc = append(iloc, be16(1)...)
			iloc = append(iloc, be32(at)...)
			iloc = append(iloc, be32(len(data))...)
			at += len(data)
			typ, assoc := "av01", []byte{2, 0x81, 0x02}
			if i == len(tiles) {
				typ, assoc = "grid", []byte{1, 0x03}
			} else {
				dimg = append(dimg, be16(id)...)
			}
			infes = append(infes, box("infe", be32(2<<24), be16(id), be16(0), []byte(typ+"\x00")))
			ipma = append(ipma, be16(id), assoc)
		}
		return box("meta", be32(0),
			box("pitm", be32(0), be16(len(items))),
			box("iloc", iloc),
			box("iinf", infes...),
			box("iref", be32(0), box("dimg", be16(len(items)), be16(len(tiles)), dimg)),
			box("iprp",
				box("ipco",
					box("av1C", config),
					box("ispe", be32(0), be32(64), be32(64)),
					box("ispe", be32(0), be32(120), be32(90))),
				box("ipma", ipma...)),
		)
	}
	at := len(ftyp) + len(meta(0)) + 8
	return append(append(ftyp, meta(at)...), box("mdat", items...)...)
}

func TestEquipmentPhoto_AVIFGrid(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "grid.avif", avifGrid(t))
	assertJPEGQuadrants(t, served, 120, 90, quadRed, quadGreen, quadBlue, quadWhite)
}

// withSize answers a picture with every declared size rewritten.
func withSize(t *testing.T, b []byte, w, h uint32) []byte {
	t.Helper()
	out := append([]byte{}, b...)
	found := false
	for i := 0; i+16 <= len(out); i++ {
		if string(out[i:i+4]) == "ispe" {
			binary.BigEndian.PutUint32(out[i+8:], w)
			binary.BigEndian.PutUint32(out[i+12:], h)
			found = true
		}
	}
	if !found {
		t.Fatalf("no ispe box")
	}
	return out
}

func TestEquipmentPhoto_AVIFRefusals(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)
	quad := heicTestFile(t, "av-quad.avif")
	config, data := onePicture(t, quad, "av1C")
	twice := avifOf(config, bytes.Repeat(data, 2))

	for _, tc := range []struct {
		name   string
		data   []byte
		status int
		reason string
	}{
		{"truncated", quad[:len(quad)-40], http.StatusUnsupportedMediaType, wantUnreadableReason},
		{"garbage", avifOf(config, []byte("not an AV1 stream at all")), http.StatusUnsupportedMediaType, wantUnreadableReason},
		{"two pictures in one item", twice, http.StatusUnsupportedMediaType, wantUnreadableReason},
		{"over 50 MP declared", withSize(t, quad, 10001, 5000), http.StatusRequestEntityTooLarge, wantTooManyPixelsReason},
		{"10 bits 4:4:4, 15 MP", heicTestFile(t, "av-deep444-15mp.avif"), http.StatusRequestEntityTooLarge, "the photo has more than 14 megapixels"},
		{"over 10 MB", append(append([]byte{}, quad...), make([]byte, 10<<20)...), http.StatusRequestEntityTooLarge, wantFileTooLargeReason},
	} {
		t.Log(tc.name)
		putHEICRefused(t, e, id, "photo.avif", tc.data, tc.status, tc.reason)
	}
	if n := equipmentPhotoRows(t, h, id); n != 0 {
		t.Errorf("equipment_photos has %d rows after the refusals, want 0", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 0 {
		t.Errorf("%d files remain after the refusals, want 0", n)
	}
}

func TestEquipmentPhoto_AVIFTenBitPhoneSize(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "phone.avif", heicTestFile(t, "av-tenbit-12mp.avif"))
	cfg, _, err := image.DecodeConfig(bytes.NewReader(served))
	if err != nil {
		t.Fatalf("decode served image: %v", err)
	}
	if cfg.Width != 4032 || cfg.Height != 3024 {
		t.Errorf("served size = %dx%d, want 4032x3024", cfg.Width, cfg.Height)
	}
}
