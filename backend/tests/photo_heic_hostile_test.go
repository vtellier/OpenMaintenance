package tests

import (
	"bytes"
	"encoding/binary"
	"image"
	"net/http"
	"testing"
)

// Issue #363 (ADR 0016): these files come from members, so what a small one
// can ask for is bounded. An image item holds one coded picture, its extents
// cannot add up to more than the file, and the video part of a file is never
// read.

// boxOf answers the payload of the first box of the given type at this level.
func boxOf(t *testing.T, b []byte, typ string) []byte {
	t.Helper()
	for i := 0; i+8 <= len(b); {
		n := int(binary.BigEndian.Uint32(b[i:]))
		if n < 8 || i+n > len(b) {
			break
		}
		if string(b[i+4:i+8]) == typ {
			return b[i+8 : i+n]
		}
		i += n
	}
	t.Fatalf("no %s box", typ)
	return nil
}

func box(typ string, payload ...[]byte) []byte {
	b := make([]byte, 8)
	copy(b[4:], typ)
	for _, p := range payload {
		b = append(b, p...)
	}
	binary.BigEndian.PutUint32(b, uint32(len(b)))
	return b
}

func be16(v int) []byte { return binary.BigEndian.AppendUint16(nil, uint16(v)) }
func be32(v int) []byte { return binary.BigEndian.AppendUint32(nil, uint32(v)) }

// onePicture takes a single-picture file apart: the codec configuration (the
// box named configType) and the coded data of its primary item.
func onePicture(t *testing.T, file []byte, configType string) (config, data []byte) {
	t.Helper()
	meta := boxOf(t, file, "meta")[4:]
	config = boxOf(t, boxOf(t, boxOf(t, meta, "iprp"), "ipco"), configType)

	// iloc version 0, the layout both encoders write: one extent an item,
	// the primary item first.
	iloc := boxOf(t, meta, "iloc")
	offSize, lenSize, baseSize := int(iloc[4]>>4), int(iloc[4]&0xf), int(iloc[5]>>4)
	if iloc[0] != 0 || offSize != 4 || lenSize != 4 {
		t.Fatalf("unexpected iloc layout: version %d, sizes %d %d", iloc[0], offSize, lenSize)
	}
	entry := iloc[8:]
	base := 0
	if baseSize == 4 {
		base = int(binary.BigEndian.Uint32(entry[4:]))
	}
	at := 4 + baseSize + 2 // past id, data reference, base offset, extent count
	off := base + int(binary.BigEndian.Uint32(entry[at:]))
	n := int(binary.BigEndian.Uint32(entry[at+4:]))
	return config, file[off : off+n]
}

func onePictureHEIC(t *testing.T) (hvcC, data []byte) {
	t.Helper()
	return onePicture(t, heicQuad(t), "hvcC")
}

// builtHEIC writes a HEIC of one 64x48 item holding data, listed as extents
// times the whole of it, with trailer appended after the media data.
func builtHEIC(hvcC, data []byte, extents int, trailer ...[]byte) []byte {
	return builtHEIF("heic", "hvc1", "hvcC", hvcC, data, extents, trailer...)
}

// avifOf writes an AVIF of one 64x48 item holding data.
func avifOf(av1C, data []byte) []byte {
	return builtHEIF("avif", "av01", "av1C", av1C, data, 1)
}

func builtHEIF(brand, itemType, configType string, config, data []byte, extents int, trailer ...[]byte) []byte {
	ftyp := box("ftyp", []byte(brand), be32(0), []byte("mif1"+brand))
	meta := func(dataAt int) []byte {
		iloc := append(be32(0), 0x44, 0x00)
		iloc = append(iloc, be16(1)...) // one item
		iloc = append(iloc, be16(1)...) // its id
		iloc = append(iloc, be16(0)...) // data reference
		iloc = append(iloc, be16(extents)...)
		for range extents {
			iloc = append(iloc, be32(dataAt)...)
			iloc = append(iloc, be32(len(data))...)
		}
		return box("meta", be32(0),
			box("hdlr", be32(0), be32(0), []byte("pict"), make([]byte, 13)),
			box("pitm", be32(0), be16(1)),
			box("iloc", iloc),
			box("iinf", be32(0), be16(1),
				box("infe", be32(2<<24), be16(1), be16(0), []byte(itemType+"\x00"))),
			box("iprp",
				box("ipco",
					box(configType, config),
					box("ispe", be32(0), be32(64), be32(48))),
				box("ipma", be32(0), be32(1), be16(1), []byte{2, 0x81, 0x02})),
		)
	}
	dataAt := len(ftyp) + len(meta(0)) + 8
	out := append(append(ftyp, meta(dataAt)...), box("mdat", data)...)
	for _, b := range trailer {
		out = append(out, b...)
	}
	return out
}

func refusedLeavingNothing(t *testing.T, name string, data []byte) {
	t.Helper()
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)
	putHEICRefused(t, e, id, name, data, http.StatusUnsupportedMediaType, wantUnreadableReason)
	if n := equipmentPhotoRows(t, h, id); n != 0 {
		t.Errorf("equipment_photos has %d rows after the refusal, want 0", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 0 {
		t.Errorf("%d files remain after the refusal, want 0", n)
	}
}

// TestEquipmentPhoto_HEICBuiltAccepted: the built file is a photo like any
// other — what makes the refusals below meaningful.
func TestEquipmentPhoto_HEICBuiltAccepted(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)
	hvcC, data := onePictureHEIC(t)

	served := putHEIC(t, e, id, "built.heic", builtHEIC(hvcC, data, 1))
	assertJPEGQuadrants(t, served, 64, 48, quadRed, quadGreen, quadBlue, quadWhite)
}

// TestEquipmentPhoto_HEICManyPicturesInOneItem: an item holds one picture.
// The decoder would keep every one of them in memory.
func TestEquipmentPhoto_HEICManyPicturesInOneItem(t *testing.T) {
	hvcC, data := onePictureHEIC(t)
	refusedLeavingNothing(t, "two.heic", builtHEIC(hvcC, bytes.Repeat(data, 2), 1))
}

// TestEquipmentPhoto_HEICExtentsBeyondTheFile: an item's extents cannot add
// up to more than the file, however often they name the same bytes.
func TestEquipmentPhoto_HEICExtentsBeyondTheFile(t *testing.T) {
	hvcC, data := onePictureHEIC(t)
	refusedLeavingNothing(t, "extents.heic", builtHEIC(hvcC, data, 2000))
}

// TestEquipmentPhoto_HEICVideoPartNotRead: the video part of a Live Photo or
// a motion photo is left alone, whatever it holds.
func TestEquipmentPhoto_HEICVideoPartNotRead(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)
	hvcC, data := onePictureHEIC(t)

	video := box("moov", []byte("not a movie at all"))
	served := putHEIC(t, e, id, "live.heic", builtHEIC(hvcC, data, 1, video))
	assertJPEGQuadrants(t, served, 64, 48, quadRed, quadGreen, quadBlue, quadWhite)
}

// withPixi answers a picture with the bits per channel its pixi box claims
// rewritten.
func withPixi(t *testing.T, b []byte, bits byte) []byte {
	t.Helper()
	out := append([]byte{}, b...)
	found := false
	for i := 4; i+9 < len(out); i++ {
		if string(out[i:i+4]) != "pixi" {
			continue
		}
		found = true
		for c := range int(out[i+8]) {
			out[i+9+c] = bits
		}
	}
	if !found {
		t.Fatalf("no pixi box")
	}
	return out
}

// TestEquipmentPhoto_HEICLoweredLimits: a kind of picture whose conversion
// cannot stay within 300 MB at 50 megapixels has a lower limit, stated in the
// reason — read from the coded pictures themselves, whatever the boxes claim.
func TestEquipmentPhoto_HEICLoweredLimits(t *testing.T) {
	e, h, baseDir := newTestServer(t)
	id := seedEquipment(t, h)

	for _, tc := range []struct {
		name, reason string
		data         []byte
	}{
		{"10 bits, 15 MP", "the photo has more than 14 megapixels",
			heicTestFile(t, "tenbit-15mp.heic")},
		{"10 bits claiming 8, 15 MP", "the photo has more than 14 megapixels",
			withPixi(t, heicTestFile(t, "tenbit-15mp.heic"), 8)},
		{"4:4:4 with alpha, 35 MP", "the photo has more than 30 megapixels",
			heicTestFile(t, "full-colour-alpha-35mp.heic")},
	} {
		t.Log(tc.name)
		putHEICRefused(t, e, id, "large.heic", tc.data, http.StatusRequestEntityTooLarge, tc.reason)
	}
	if n := equipmentPhotoRows(t, h, id); n != 0 {
		t.Errorf("equipment_photos has %d rows after the refusals, want 0", n)
	}
	if n := countFiles(t, equipmentPhotoDir(baseDir, id)); n != 0 {
		t.Errorf("%d files remain after the refusals, want 0", n)
	}
}

// TestEquipmentPhoto_HEICTenBitPhoneSize: a 10-bit photo of a phone's usual
// size is inside its limit.
func TestEquipmentPhoto_HEICTenBitPhoneSize(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	served := putHEIC(t, e, id, "phone.heic", heicTestFile(t, "tenbit-12mp.heic"))
	cfg, _, err := image.DecodeConfig(bytes.NewReader(served))
	if err != nil {
		t.Fatalf("decode served image: %v", err)
	}
	if cfg.Width != 4032 || cfg.Height != 3024 {
		t.Errorf("served size = %dx%d, want 4032x3024", cfg.Width, cfg.Height)
	}
}
