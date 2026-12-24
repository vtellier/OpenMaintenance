package attachments

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"image"
	"image/color"
	"testing"
)

// Issue #317, slice 2: a small copy of a photo is turned the right way up
// (doc/file-storage.md, "Small copies of photos"; ADR 0015). The orientation
// is read from the photo itself, a few bytes of a JPEG, with the module's own
// small reader, and applied to the copy, which no longer carries it.

// exifApp1 builds an APP1 segment whose payload is an EXIF TIFF block holding
// one IFD0 entry: the orientation tag, as a SHORT. byteOrder is "II" or "MM".
func exifApp1(t *testing.T, byteOrder string, orientation uint16) []byte {
	t.Helper()
	var order binary.ByteOrder = binary.LittleEndian
	if byteOrder == "MM" {
		order = binary.BigEndian
	}
	tiff := new(bytes.Buffer)
	tiff.WriteString(byteOrder)
	for _, v := range []any{
		uint16(42),     // the TIFF magic
		uint32(8),      // IFD0 starts right after the 8-byte header
		uint16(1),      // one entry
		uint16(0x0112), // the orientation tag
		uint16(3),      // SHORT
		uint32(1),      // one value
		orientation,    // the value, in the first two bytes of the field
		uint16(0),      // padding
		uint32(0),      // no next IFD
	} {
		if err := binary.Write(tiff, order, v); err != nil {
			t.Fatalf("write EXIF: %v", err)
		}
	}
	payload := append([]byte("Exif\x00\x00"), tiff.Bytes()...)
	return jpegSegment(0xE1, payload)
}

// jpegSegment builds one marker segment: the marker, its big-endian length
// (its own two bytes included) and its payload.
func jpegSegment(marker byte, payload []byte) []byte {
	seg := new(bytes.Buffer)
	seg.Write([]byte{0xFF, marker})
	binary.Write(seg, binary.BigEndian, uint16(len(payload)+2))
	seg.Write(payload)
	return seg.Bytes()
}

// jpegWith joins SOI, the given segments and EOI into a JPEG byte stream. The
// image data itself is irrelevant to the orientation reader.
func jpegWith(segments ...[]byte) []byte {
	out := []byte{0xFF, 0xD8}
	for _, s := range segments {
		out = append(out, s...)
	}
	return append(out, 0xFF, 0xD9)
}

// app0 builds a JFIF APP0 segment, the kind a camera writes before its EXIF.
func app0() []byte {
	return jpegSegment(0xE0, append([]byte("JFIF\x00"), 0x01, 0x02, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00))
}

// xmpApp1 builds an APP1 segment that is not EXIF.
func xmpApp1() []byte {
	return jpegSegment(0xE1, []byte("http://ns.adobe.com/xap/1.0/\x00"))
}

func TestJPEGOrientation(t *testing.T) {
	type testCase struct {
		name string
		jpeg []byte
		want int
	}
	tests := []testCase{
		{"no segment at all", jpegWith(), 1},
		{"an APP0 and no EXIF", jpegWith(app0()), 1},
		{"an APP1 that is not EXIF (XMP)", jpegWith(xmpApp1()), 1},
		{"a PNG, not a JPEG", []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}, 1},
		{"empty", nil, 1},
		{"truncated SOI", []byte{0xFF}, 1},
		{"truncated segment length", []byte{0xFF, 0xD8, 0xFF, 0xE1, 0x00}, 1},
		{"truncated EXIF payload", jpegWith([]byte{0xFF, 0xE1, 0x00, 0x20, 'E', 'x', 'i', 'f', 0, 0, 'I', 'I'}), 1},
		{"an XMP APP1 before the EXIF one", jpegWith(xmpApp1(), exifApp1(t, "II", 6)), 6},
		{"orientation 0, out of range", jpegWith(exifApp1(t, "II", 0)), 1},
		{"orientation 9, out of range", jpegWith(exifApp1(t, "MM", 9)), 1},
	}
	for _, order := range []string{"II", "MM"} {
		for o := 1; o <= 8; o++ {
			tests = append(tests, testCase{
				name: fmt.Sprintf("orientation %d in %s", o, order),
				jpeg: jpegWith(app0(), exifApp1(t, order, uint16(o))),
				want: o,
			})
		}
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := jpegOrientation(bytes.NewReader(tt.jpeg)); got != tt.want {
				t.Errorf("jpegOrientation = %d, want %d", got, tt.want)
			}
		})
	}
}

// The IFD0 offset in the TIFF header is honored, not assumed to be 8.
func TestJPEGOrientationIFDOffset(t *testing.T) {
	var order binary.ByteOrder = binary.LittleEndian
	tiff := new(bytes.Buffer)
	tiff.WriteString("II")
	binary.Write(tiff, order, uint16(42))
	binary.Write(tiff, order, uint32(14)) // IFD0 after 6 bytes of padding
	tiff.Write([]byte{0, 0, 0, 0, 0, 0})
	binary.Write(tiff, order, uint16(1))
	binary.Write(tiff, order, uint16(0x0112))
	binary.Write(tiff, order, uint16(3))
	binary.Write(tiff, order, uint32(1))
	binary.Write(tiff, order, uint16(8))
	binary.Write(tiff, order, uint16(0))
	binary.Write(tiff, order, uint32(0))
	payload := append([]byte("Exif\x00\x00"), tiff.Bytes()...)

	if got := jpegOrientation(bytes.NewReader(jpegWith(jpegSegment(0xE1, payload)))); got != 8 {
		t.Errorf("jpegOrientation = %d, want 8", got)
	}
}

// the orientation test image: 3x2, each pixel a different color.
var orientColors = map[string]color.RGBA{
	"red":     {255, 0, 0, 255},
	"green":   {0, 255, 0, 255},
	"blue":    {0, 0, 255, 255},
	"yellow":  {255, 255, 0, 255},
	"cyan":    {0, 255, 255, 255},
	"magenta": {255, 0, 255, 255},
}

// orientImage builds the 3x2 test image:
//
//	red    green  blue
//	yellow cyan   magenta
func orientImage() *image.RGBA {
	img := image.NewRGBA(image.Rect(0, 0, 3, 2))
	rows := [][]string{
		{"red", "green", "blue"},
		{"yellow", "cyan", "magenta"},
	}
	for y, row := range rows {
		for x, name := range row {
			img.Set(x, y, orientColors[name])
		}
	}
	return img
}

// assertGrid fails unless img is w x h and its pixels, row by row, are the
// named colors of rows.
func assertGrid(t *testing.T, img image.Image, w, h int, rows [][]string) {
	t.Helper()
	b := img.Bounds()
	if b.Dx() != w || b.Dy() != h {
		t.Fatalf("bounds = %v, want %dx%d", b, w, h)
	}
	for y, row := range rows {
		for x, name := range row {
			got := color.RGBAModel.Convert(img.At(b.Min.X+x, b.Min.Y+y)).(color.RGBA)
			if want := orientColors[name]; got != want {
				t.Errorf("pixel (%d,%d) = %v, want %s %v", x, y, got, name, want)
			}
		}
	}
}

func TestOriented(t *testing.T) {
	// The expected grids are the EXIF orientations applied to the test image,
	// written out by hand from what each orientation value means.
	tests := []struct {
		name        string
		orientation int
		w, h        int
		rows        [][]string
	}{
		{"1, as stored", 1, 3, 2, [][]string{
			{"red", "green", "blue"},
			{"yellow", "cyan", "magenta"},
		}},
		{"2, mirrored horizontally", 2, 3, 2, [][]string{
			{"blue", "green", "red"},
			{"magenta", "cyan", "yellow"},
		}},
		{"3, rotated 180", 3, 3, 2, [][]string{
			{"magenta", "cyan", "yellow"},
			{"blue", "green", "red"},
		}},
		{"4, mirrored vertically", 4, 3, 2, [][]string{
			{"yellow", "cyan", "magenta"},
			{"red", "green", "blue"},
		}},
		{"5, transposed", 5, 2, 3, [][]string{
			{"red", "yellow"},
			{"green", "cyan"},
			{"blue", "magenta"},
		}},
		{"6, rotated 90 clockwise", 6, 2, 3, [][]string{
			{"yellow", "red"},
			{"cyan", "green"},
			{"magenta", "blue"},
		}},
		{"7, transversed", 7, 2, 3, [][]string{
			{"magenta", "blue"},
			{"cyan", "green"},
			{"yellow", "red"},
		}},
		{"8, rotated 270 clockwise", 8, 2, 3, [][]string{
			{"blue", "magenta"},
			{"green", "cyan"},
			{"red", "yellow"},
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assertGrid(t, oriented(orientImage(), tt.orientation), tt.w, tt.h, tt.rows)
		})
	}
}

// A meaningless orientation leaves the image as it is.
func TestOrientedNoOrientation(t *testing.T) {
	for _, o := range []int{0, 9, -1} {
		img := oriented(orientImage(), o)
		assertGrid(t, img, 3, 2, [][]string{
			{"red", "green", "blue"},
			{"yellow", "cyan", "magenta"},
		})
	}
}
