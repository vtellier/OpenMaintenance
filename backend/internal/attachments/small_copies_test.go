package attachments

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/gif"
	"image/jpeg"
	"image/png"
	"io/fs"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

// Issue #317, slice 2: small copies of photos (doc/file-storage.md, "Small
// copies of photos"; ADR 0015). The photo routes take a size; the server
// makes the copy on the first request, as a JPEG, turned the right way up,
// in cache/photos/ beside files/, one at a time, and serves the original
// whenever a copy cannot be made.

// testImage builds a w x h image, red on the left half, blue on the right.
func testImage(w, h int) *image.RGBA {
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

func encodeJPEG(t *testing.T, img image.Image) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 90}); err != nil {
		t.Fatalf("encode jpeg: %v", err)
	}
	return buf.Bytes()
}

func encodePNG(t *testing.T, img image.Image) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	return buf.Bytes()
}

// encodeGIF builds an animated GIF of the given frames.
func encodeGIF(t *testing.T, frames ...image.Image) []byte {
	t.Helper()
	g := &gif.GIF{}
	for _, f := range frames {
		p := image.NewPaletted(f.Bounds(), color.Palette{color.Black, color.White, color.RGBA{255, 0, 0, 255}, color.RGBA{0, 0, 255, 255}})
		draw.Draw(p, p.Bounds(), f, f.Bounds().Min, draw.Src)
		g.Image = append(g.Image, p)
		g.Delay = append(g.Delay, 10)
	}
	var buf bytes.Buffer
	if err := gif.EncodeAll(&buf, g); err != nil {
		t.Fatalf("encode gif: %v", err)
	}
	return buf.Bytes()
}

// encodeOffsetGIF builds a GIF whose canvas is 400x400 and whose only frame
// is 200x200, red, sitting at the offset (100, 100): a frame smaller than its
// canvas, as an optimized animation's first frame can be.
func encodeOffsetGIF(t *testing.T) []byte {
	t.Helper()
	frame := image.NewPaletted(image.Rect(100, 100, 300, 300), color.Palette{color.RGBA{255, 0, 0, 255}})
	g := &gif.GIF{
		Image:  []*image.Paletted{frame},
		Delay:  []int{10},
		Config: image.Config{ColorModel: frame.Palette, Width: 400, Height: 400},
	}
	var buf bytes.Buffer
	if err := gif.EncodeAll(&buf, g); err != nil {
		t.Fatalf("encode gif: %v", err)
	}
	return buf.Bytes()
}

// withOrientation splices an EXIF APP1 segment holding the orientation into a
// JPEG, right after SOI.
func withOrientation(t *testing.T, jpegBytes []byte, orientation uint16) []byte {
	t.Helper()
	out := append([]byte{}, jpegBytes[:2]...)
	out = append(out, exifApp1(t, "II", orientation)...)
	return append(out, jpegBytes[2:]...)
}

// webpFixture is a 400x200 WebP, red on the left half, blue on the right
// (made with PIL, quality 80), small enough to carry in a test.
const webpFixtureB64 = "UklGRhQBAABXRUJQVlA4IAgBAABQFwCdASqQAcgAPm02mUmkIyKhIWgAgA2JaW7hdqvAD8ANMB+AH6qgAxzJkyZLyfNmzZs2bNmzZs2M5MAgQIECBAgQIEBLLRs2bNmzZs2bNmwbInIWLFixYsWLFimsichYsWLFixYsWKayJyFixYsWLFixYprInIWLFixYsWLFimsichYsWLFixYsWKayJyFixYsWLFixYprInIWLFixYsWLFimsichYsWLFixYsWKayJyFixYsWLFixYprInIWLFimAAA/v9wPf1pZ9FQbdvrNX07VL/j4pmaVFP8p//+sJX7BqhePdMbmtSjMKhPiaBB1zVHNUc1RzVHNUc1RzVHNUc1RzVHAAA="

func webpFixture(t *testing.T) []byte {
	t.Helper()
	b, err := base64.StdEncoding.DecodeString(webpFixtureB64)
	if err != nil {
		t.Fatalf("decode webp fixture: %v", err)
	}
	return b
}

// headerJPEG builds a JPEG header claiming a w x h image, with no image data:
// enough for image.DecodeConfig, not for image.Decode.
func headerJPEG(t *testing.T, w, h int) []byte {
	t.Helper()
	sof := new(bytes.Buffer)
	sof.WriteByte(8) // precision
	binary.Write(sof, binary.BigEndian, uint16(h))
	binary.Write(sof, binary.BigEndian, uint16(w))
	sof.WriteByte(3) // components
	for i := 1; i <= 3; i++ {
		sof.WriteByte(byte(i))
		sof.WriteByte(0x11)
		sof.WriteByte(0)
	}
	// The scan header DecodeConfig reads up to, with no scan data after it.
	sos := new(bytes.Buffer)
	sos.WriteByte(3) // components in the scan
	for i := 1; i <= 3; i++ {
		sos.WriteByte(byte(i))
		sos.WriteByte(0)
	}
	sos.WriteByte(0)  // Ss
	sos.WriteByte(63) // Se
	sos.WriteByte(0)  // Ah/Al
	out := new(bytes.Buffer)
	out.Write([]byte{0xFF, 0xD8})
	out.Write([]byte{0xFF, 0xC0})
	binary.Write(out, binary.BigEndian, uint16(sof.Len()+2))
	out.Write(sof.Bytes())
	out.Write([]byte{0xFF, 0xDA})
	binary.Write(out, binary.BigEndian, uint16(sos.Len()+2))
	out.Write(sos.Bytes())
	out.Write([]byte{0xFF, 0xD9})
	return out.Bytes()
}

// addPhoto stores content as a new attachment of o and answers it.
func addSizedPhoto(t *testing.T, s *Store, o Owner, name string, content []byte) Attachment {
	t.Helper()
	a, err := s.Add(o, name, int64(len(content)), bytes.NewReader(content), nil)
	if err != nil {
		t.Fatalf("add %s: %v", name, err)
	}
	return a
}

// copyPath is the absolute path the copy of a's photo would be kept at.
func copyPath(s *Store, o Owner, a Attachment, size Size) string {
	return s.abs(photoCacheRel(size, o.path(a.Name)))
}

// decodeCopy opens the copy at path and answers its dimensions and format.
func decodeCopy(t *testing.T, path string) (int, int, string) {
	t.Helper()
	f, err := os.Open(path)
	if err != nil {
		t.Fatalf("open copy: %v", err)
	}
	defer f.Close()
	img, format, err := image.Decode(f)
	if err != nil {
		t.Fatalf("decode copy: %v", err)
	}
	b := img.Bounds()
	return b.Dx(), b.Dy(), format
}

// copyPixel answers the color of one pixel of the copy at path.
func copyPixel(t *testing.T, path string, x, y int) color.RGBA {
	t.Helper()
	f, err := os.Open(path)
	if err != nil {
		t.Fatalf("open copy: %v", err)
	}
	defer f.Close()
	img, _, err := image.Decode(f)
	if err != nil {
		t.Fatalf("decode copy: %v", err)
	}
	return color.RGBAModel.Convert(img.At(x, y)).(color.RGBA)
}

// assertNoCopy fails when a copy of a's photo exists at the given size.
func assertNoCopy(t *testing.T, s *Store, o Owner, a Attachment, size Size) {
	t.Helper()
	if _, err := os.Stat(copyPath(s, o, a, size)); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("a copy exists at %s, want none", copyPath(s, o, a, size))
	}
}

// assertOriginal fails unless d serves the original file of a, byte for byte.
func assertOriginal(t *testing.T, s *Store, o Owner, a Attachment, content []byte, d Download) {
	t.Helper()
	if want := s.abs(o.path(a.Name)); d.Path != want {
		t.Errorf("served path = %s, want the original %s", d.Path, want)
	}
	got, err := os.ReadFile(d.Path)
	if err != nil {
		t.Fatalf("read served file: %v", err)
	}
	if !bytes.Equal(got, content) {
		t.Errorf("served %d bytes, want the original %d", len(got), len(content))
	}
}

func TestParseSize(t *testing.T) {
	tests := []struct {
		in   string
		want Size
	}{
		{"small", SizeSmall},
		{"medium", SizeMedium},
		{"", ""},
		{"large", ""},
		{"Small", ""},
		{" small", ""},
		{"small ", ""},
	}
	for _, tt := range tests {
		t.Run(fmt.Sprintf("%q", tt.in), func(t *testing.T) {
			if got := ParseSize(tt.in); got != tt.want {
				t.Errorf("ParseSize(%q) = %q, want %q", tt.in, got, tt.want)
			}
		})
	}
}

func TestSizeLongestSide(t *testing.T) {
	if got := SizeSmall.longestSide(); got != 200 {
		t.Errorf("small longest side = %d, want 200", got)
	}
	if got := SizeMedium.longestSide(); got != 1000 {
		t.Errorf("medium longest side = %d, want 1000", got)
	}
	if got := Size("").longestSide(); got != 0 {
		t.Errorf("no size longest side = %d, want 0", got)
	}
}

func TestPhotoCacheRel(t *testing.T) {
	tests := []struct {
		size    Size
		relPath string
		want    string
	}{
		{SizeSmall, "files/equipments/12/tasks/7/abc.png", "cache/photos/small/equipments/12/tasks/7/abc.jpg"},
		{SizeMedium, "files/equipments/3/photo/xyz.webp", "cache/photos/medium/equipments/3/photo/xyz.jpg"},
		{SizeSmall, "files/equipments/12/interventions/42/abc.jpeg", "cache/photos/small/equipments/12/interventions/42/abc.jpg"},
	}
	for _, tt := range tests {
		t.Run(tt.relPath, func(t *testing.T) {
			if got := photoCacheRel(tt.size, tt.relPath); got != tt.want {
				t.Errorf("photoCacheRel(%q, %q) = %q, want %q", tt.size, tt.relPath, got, tt.want)
			}
		})
	}
}

// A photo of any allowed type, larger than the requested size, gets a JPEG
// copy whose longest side is the size's, kept under cache/photos/; the
// original is untouched.
func TestOpenSizedMakesACopy(t *testing.T) {
	tests := []struct {
		name    string
		content []byte
	}{
		{"jpeg", encodeJPEG(t, testImage(400, 200))},
		{"png", encodePNG(t, testImage(400, 200))},
		{"webp", webpFixture(t)},
		{"animated gif", encodeGIF(t, testImage(400, 200), testImage(400, 200))},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := newTestStore(t)
			o := TaskPhotos(1, 7)
			a := addSizedPhoto(t, s, o, "photo", tt.content)

			d, err := s.OpenSized(o, a.Name, SizeSmall)
			if err != nil {
				t.Fatalf("OpenSized: %v", err)
			}
			if want := copyPath(s, o, a, SizeSmall); d.Path != want {
				t.Fatalf("served path = %s, want the copy %s", d.Path, want)
			}
			if d.MimeType != "image/jpeg" {
				t.Errorf("MimeType = %q, want image/jpeg", d.MimeType)
			}
			if d.Disposition != "inline" {
				t.Errorf("Disposition = %q, want inline", d.Disposition)
			}
			w, h, format := decodeCopy(t, d.Path)
			if format != "jpeg" {
				t.Errorf("copy format = %q, want jpeg", format)
			}
			if w != 200 || h != 100 {
				t.Errorf("copy is %dx%d, want 200x100", w, h)
			}
			// The original is untouched.
			got, err := os.ReadFile(s.abs(o.path(a.Name)))
			if err != nil {
				t.Fatalf("read original: %v", err)
			}
			if !bytes.Equal(got, tt.content) {
				t.Errorf("the original changed (%d bytes, want %d)", len(got), len(tt.content))
			}
		})
	}
}

// The original is served, never an error, when no copy is made: no size
// asked, a photo already smaller than the size, one that cannot be decoded,
// one over 50 megapixels, and a document, which is not a photo.
func TestOpenSizedServesTheOriginal(t *testing.T) {
	tests := []struct {
		name    string
		owner   func() Owner
		photo   string
		content []byte
		size    Size
	}{
		{"no size asked", func() Owner { return TaskPhotos(1, 7) }, "photo", encodeJPEG(t, testImage(400, 200)), ""},
		{"already smaller than medium", func() Owner { return TaskPhotos(1, 7) }, "photo", encodeJPEG(t, testImage(400, 300)), SizeMedium},
		{"already smaller than small", func() Owner { return TaskPhotos(1, 7) }, "photo", encodePNG(t, testImage(100, 50)), SizeSmall},
		{"cannot be decoded", func() Owner { return TaskPhotos(1, 7) }, "photo", photoBlob, SizeSmall},
		{"over 50 megapixels", func() Owner { return TaskPhotos(1, 7) }, "photo", headerJPEG(t, 8000, 7000), SizeSmall},
		{"a document, not a photo", func() Owner { return EquipmentDocuments(1) }, "manual.pdf", []byte("%PDF-1.4 fake"), SizeSmall},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := newTestStore(t)
			o := tt.owner()
			a := addSizedPhoto(t, s, o, tt.photo, tt.content)

			d, err := s.OpenSized(o, a.Name, tt.size)
			if err != nil {
				t.Fatalf("OpenSized: %v", err)
			}
			assertOriginal(t, s, o, a, tt.content, d)
			if tt.size != "" {
				assertNoCopy(t, s, o, a, tt.size)
			}
		})
	}
}

// A copy that cannot be written — a regular file where cache/photos/ should
// be, as a full disk would — leaves the original served, never an error
// (doc/file-storage.md, "Small copies of photos").
func TestOpenSizedUnwritableCopyServesTheOriginal(t *testing.T) {
	s := newTestStore(t)
	o := TaskPhotos(1, 7)
	content := encodeJPEG(t, testImage(400, 200))
	a := addSizedPhoto(t, s, o, "photo.jpg", content)

	if err := os.MkdirAll(s.abs("cache"), 0755); err != nil {
		t.Fatalf("mkdir cache: %v", err)
	}
	if err := os.WriteFile(s.abs(photoCacheRoot), []byte("blocking file"), 0644); err != nil {
		t.Fatalf("write the blocking file: %v", err)
	}

	d, err := s.OpenSized(o, a.Name, SizeSmall)
	if err != nil {
		t.Fatalf("OpenSized: %v", err)
	}
	assertOriginal(t, s, o, a, content, d)
	// Nothing was written under the cache: the blocking file is still there.
	if info, err := os.Stat(s.abs(photoCacheRoot)); err != nil || !info.Mode().IsRegular() {
		t.Errorf("cache/photos = %v, %v; want the blocking regular file", info, err)
	}
}

// A copy carries none of the photo's EXIF: the orientation is applied to the
// pixels and nothing else of the photo's data (place, camera) is in the copy
// (doc/file-storage.md, "Small copies of photos").
func TestOpenSizedCopyCarriesNoEXIF(t *testing.T) {
	s := newTestStore(t)
	o := TaskPhotos(1, 7)
	content := withOrientation(t, encodeJPEG(t, testImage(400, 200)), 6)
	a := addSizedPhoto(t, s, o, "photo.jpg", content)

	d, err := s.OpenSized(o, a.Name, SizeSmall)
	if err != nil {
		t.Fatalf("OpenSized: %v", err)
	}
	if want := copyPath(s, o, a, SizeSmall); d.Path != want {
		t.Fatalf("served path = %s, want the copy %s", d.Path, want)
	}
	copyBytes, err := os.ReadFile(d.Path)
	if err != nil {
		t.Fatalf("read the copy: %v", err)
	}
	if bytes.Contains(copyBytes, []byte("Exif\x00\x00")) {
		t.Errorf("the copy carries an EXIF segment, want none")
	}
	if got := jpegOrientation(bytes.NewReader(copyBytes)); got != 1 {
		t.Errorf("the copy reads orientation %d, want 1 (none)", got)
	}
}

// makeCopy says why no copy was made, so the caller can serve the original.
func TestMakeCopyRefusals(t *testing.T) {
	tests := []struct {
		name    string
		content []byte
		size    Size
		// wantErr is the refusal expected; nil when any failure will do.
		wantErr error
		// notErr is an error that must not be the answer.
		notErr error
	}{
		{"already smaller than the size", encodePNG(t, testImage(400, 300)), SizeMedium, errAlreadySmall, nil},
		{"over 50 megapixels", headerJPEG(t, 8000, 7000), SizeSmall, errTooManyPixels, nil},
		// Just under the cap, the copy is attempted and fails on the missing data.
		{"just under the cap, the copy is attempted", headerJPEG(t, 7000, 7000), SizeSmall, nil, errTooManyPixels},
		{"cannot be decoded", photoBlob, SizeSmall, nil, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := newTestStore(t)
			o := TaskPhotos(1, 7)
			a := addSizedPhoto(t, s, o, "photo", tt.content)

			err := s.makeCopy(o.path(a.Name), copyPath(s, o, a, tt.size), tt.size.longestSide())
			if tt.wantErr != nil {
				if !errors.Is(err, tt.wantErr) {
					t.Errorf("err = %v, want %v", err, tt.wantErr)
				}
			} else if err == nil {
				t.Errorf("err = nil, want a failure")
			}
			if tt.notErr != nil && errors.Is(err, tt.notErr) {
				t.Errorf("err = %v, want not %v", err, tt.notErr)
			}
		})
	}
}

// The orientation a phone wrote in the photo is applied to the copy: a
// stored 400x200 JPEG with orientation 6 (rotate 90 clockwise) gives a
// 100x200 copy, its top half red and its bottom half blue.
func TestOpenSizedAppliesOrientation(t *testing.T) {
	s := newTestStore(t)
	o := TaskPhotos(1, 7)
	content := withOrientation(t, encodeJPEG(t, testImage(400, 200)), 6)
	a := addSizedPhoto(t, s, o, "photo.jpg", content)

	d, err := s.OpenSized(o, a.Name, SizeSmall)
	if err != nil {
		t.Fatalf("OpenSized: %v", err)
	}
	w, h, _ := decodeCopy(t, d.Path)
	if w != 100 || h != 200 {
		t.Fatalf("copy is %dx%d, want 100x200", w, h)
	}
	f, err := os.Open(d.Path)
	if err != nil {
		t.Fatalf("open copy: %v", err)
	}
	defer f.Close()
	img, _, err := image.Decode(f)
	if err != nil {
		t.Fatalf("decode copy: %v", err)
	}
	// JPEG is lossy: sample the middle of each half and compare channels.
	top := color.RGBAModel.Convert(img.At(50, 25)).(color.RGBA)
	if top.R < 200 || top.B > 80 {
		t.Errorf("top half pixel = %v, want red", top)
	}
	bottom := color.RGBAModel.Convert(img.At(50, 175)).(color.RGBA)
	if bottom.B < 200 || bottom.R > 80 {
		t.Errorf("bottom half pixel = %v, want blue", bottom)
	}
}

// A transparent photo gets a white background in its JPEG copy, not black: a
// JPEG has no alpha channel (issue #317 review).
func TestOpenSizedTransparentPhotoGetsAWhiteBackground(t *testing.T) {
	s := newTestStore(t)
	o := TaskPhotos(1, 7)
	// A 400x200 PNG, red on the left half, fully transparent on the right.
	img := image.NewRGBA(image.Rect(0, 0, 400, 200))
	for y := 0; y < 200; y++ {
		for x := 0; x < 200; x++ {
			img.SetRGBA(x, y, color.RGBA{255, 0, 0, 255})
		}
	}
	a := addSizedPhoto(t, s, o, "photo.png", encodePNG(t, img))

	d, err := s.OpenSized(o, a.Name, SizeSmall)
	if err != nil {
		t.Fatalf("OpenSized: %v", err)
	}
	if want := copyPath(s, o, a, SizeSmall); d.Path != want {
		t.Fatalf("served path = %s, want the copy %s", d.Path, want)
	}
	w, h, _ := decodeCopy(t, d.Path)
	if w != 200 || h != 100 {
		t.Fatalf("copy is %dx%d, want 200x100", w, h)
	}
	// JPEG is lossy: sample the middle of each half and compare channels.
	left := copyPixel(t, d.Path, 50, 50)
	if left.R < 200 || left.B > 80 {
		t.Errorf("left half pixel = %v, want red", left)
	}
	right := copyPixel(t, d.Path, 150, 50)
	if right.R < 200 || right.G < 200 || right.B < 200 {
		t.Errorf("transparent right half pixel = %v, want white", right)
	}
}

// A GIF whose first frame is smaller than its canvas gives a copy of the
// whole canvas, the frame drawn at its place — not the frame stretched to
// fill the copy (issue #317 review).
func TestOpenSizedGIFFrameSmallerThanItsCanvas(t *testing.T) {
	s := newTestStore(t)
	o := TaskPhotos(1, 7)
	a := addSizedPhoto(t, s, o, "photo.gif", encodeOffsetGIF(t))

	d, err := s.OpenSized(o, a.Name, SizeSmall)
	if err != nil {
		t.Fatalf("OpenSized: %v", err)
	}
	if want := copyPath(s, o, a, SizeSmall); d.Path != want {
		t.Fatalf("served path = %s, want the copy %s", d.Path, want)
	}
	w, h, _ := decodeCopy(t, d.Path)
	if w != 200 || h != 200 {
		t.Fatalf("copy is %dx%d, want 200x200 (the 400x400 canvas at small)", w, h)
	}
	// The frame covers the canvas' (100,100)-(300,300), so the copy's
	// (50,50)-(150,150); the rest of the canvas is empty, hence white.
	// JPEG is lossy: sample away from the edges and compare channels.
	center := copyPixel(t, d.Path, 100, 100)
	if center.R < 200 || center.B > 80 {
		t.Errorf("center pixel = %v, want red (the frame)", center)
	}
	inside := copyPixel(t, d.Path, 60, 60)
	if inside.R < 200 || inside.B > 80 {
		t.Errorf("pixel (60,60) = %v, want red (inside the frame)", inside)
	}
	for _, p := range [][2]int{{25, 25}, {175, 175}, {25, 175}, {175, 25}} {
		px := copyPixel(t, d.Path, p[0], p[1])
		if px.R < 200 || px.G < 200 || px.B < 200 {
			t.Errorf("pixel %v = %v, want white (outside the frame)", p, px)
		}
	}
}

// A copy is made once and kept: a second request serves it without remaking
// it, and deleting cache/photos/ makes the next request make it again.
func TestOpenSizedCopyIsKeptAndRemade(t *testing.T) {
	s := newTestStore(t)
	o := TaskPhotos(1, 7)
	a := addSizedPhoto(t, s, o, "photo.jpg", encodeJPEG(t, testImage(400, 200)))

	d, err := s.OpenSized(o, a.Name, SizeSmall)
	if err != nil {
		t.Fatalf("first OpenSized: %v", err)
	}
	old := time.Now().Add(-time.Hour)
	if err := os.Chtimes(d.Path, old, old); err != nil {
		t.Fatalf("chtimes: %v", err)
	}
	d2, err := s.OpenSized(o, a.Name, SizeSmall)
	if err != nil {
		t.Fatalf("second OpenSized: %v", err)
	}
	if d2.Path != d.Path {
		t.Fatalf("second request served %s, want the same copy %s", d2.Path, d.Path)
	}
	info, err := os.Stat(d.Path)
	if err != nil {
		t.Fatalf("stat copy: %v", err)
	}
	if info.ModTime().Unix() != old.Unix() {
		t.Errorf("the copy was remade (mtime %v, want kept at %v)", info.ModTime(), old)
	}

	// The cache can be deleted at any time: the copy is made again.
	if err := os.RemoveAll(s.abs(photoCacheRoot)); err != nil {
		t.Fatalf("remove cache: %v", err)
	}
	d3, err := s.OpenSized(o, a.Name, SizeSmall)
	if err != nil {
		t.Fatalf("third OpenSized: %v", err)
	}
	w, h, _ := decodeCopy(t, d3.Path)
	if w != 200 || h != 100 {
		t.Errorf("remade copy is %dx%d, want 200x100", w, h)
	}
}

// Issue #317 review: a photo deleted while its copy is being made must not
// leave the copy behind — a copy is removed with its photo
// (doc/file-storage.md, "Small copies of photos"). The deletion lands after
// the photo was read and its copies removed, but before the copy is renamed
// into place: the removal finds no copy yet, and only makeCopy can take the
// renamed copy back.
func TestSmallCopy_PhotoDeletedMidCopyLeavesNoCopy(t *testing.T) {
	s := newTestStore(t)
	o := TaskPhotos(1, 7)
	a := addSizedPhoto(t, s, o, "photo.jpg", encodeJPEG(t, testImage(400, 200)))
	relPath := o.path(a.Name)
	cacheAbs := copyPath(s, o, a, SizeSmall)

	orig := beforeCopyRename
	beforeCopyRename = func() {
		// The photo is deleted, and its copies removed, while the copy is
		// being made — after the original was read, before the rename.
		if err := os.Remove(s.abs(relPath)); err != nil {
			t.Errorf("remove the photo mid-copy: %v", err)
		}
		s.removeCopies(relPath) // finds no copy yet
	}
	t.Cleanup(func() { beforeCopyRename = orig })

	path, ok := s.smallCopy(relPath, SizeSmall)
	if ok {
		t.Errorf("smallCopy = %s, true; want false, the photo being gone", path)
	}
	if _, err := os.Stat(cacheAbs); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("a copy outlives its photo at %s", cacheAbs)
	}
}

// One copy is made at a time: concurrent requests for the same new copy all
// wait and get the same, complete copy (run with -race).
func TestOpenSizedOneCopyAtATime(t *testing.T) {
	s := newTestStore(t)
	o := TaskPhotos(1, 7)
	a := addSizedPhoto(t, s, o, "photo.jpg", encodeJPEG(t, testImage(400, 200)))

	const n = 8
	paths := make([]string, n)
	errs := make([]error, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			d, err := s.OpenSized(o, a.Name, SizeSmall)
			paths[i], errs[i] = d.Path, err
		}(i)
	}
	wg.Wait()
	for i := 0; i < n; i++ {
		if errs[i] != nil {
			t.Errorf("request %d: %v", i, errs[i])
		}
		if paths[i] != paths[0] {
			t.Errorf("request %d got %s, want the same copy %s", i, paths[i], paths[0])
		}
	}
	w, h, _ := decodeCopy(t, paths[0])
	if w != 200 || h != 100 {
		t.Errorf("copy is %dx%d, want 200x100", w, h)
	}
	entries, err := os.ReadDir(filepath.Dir(paths[0]))
	if err != nil {
		t.Fatalf("read cache dir: %v", err)
	}
	if len(entries) != 1 {
		t.Errorf("%d files in the cache dir, want exactly the one copy", len(entries))
	}
}
