package attachments

import (
	"encoding/binary"
	"image"
	"runtime"
	"testing"
)

// Issue #363, slice 3: the geometry a HEIC carries is applied to the colour
// planes themselves, never through a full RGBA copy — an iPhone portrait
// photo is always rotated, and the RGBA copy would not fit the memory a
// conversion may take. These tests pin the plane rotation against the
// RGBA-based oriented() of issue #317, the EXIF-to-turn mapping, the clean
// aperture arithmetic and the Display P3 detection in an ICC profile.

// testYCbCr builds a w x h 4:2:0 picture whose every pixel differs, so a
// wrong mapping shows.
func testYCbCr(w, h int) *image.YCbCr {
	img := image.NewYCbCr(image.Rect(0, 0, w, h), image.YCbCrSubsampleRatio420)
	for i := range img.Y {
		img.Y[i] = uint8(i*7 + 3)
	}
	for i := range img.Cb {
		img.Cb[i] = uint8(i*5 + 11)
		img.Cr[i] = uint8(i*3 + 23)
	}
	return img
}

// samePixels reports whether a and b cover the same rectangle with the same
// colours, compared at the 8 bits per channel oriented() keeps: a YCbCr's or
// an NRGBA64's RGBA() answers 16-bit precise values, which never equal the
// 8-bit replicated ones of the RGBA oriented() builds, so both sides are
// shifted down before comparing.
func samePixels(a, b image.Image) bool {
	if a.Bounds() != b.Bounds() {
		return false
	}
	r := a.Bounds()
	for y := r.Min.Y; y < r.Max.Y; y++ {
		for x := r.Min.X; x < r.Max.X; x++ {
			ra, ga, ba, aa := a.At(x, y).RGBA()
			rb, gb, bb, ab := b.At(x, y).RGBA()
			if ra>>8 != rb>>8 || ga>>8 != gb>>8 || ba>>8 != bb>>8 || aa>>8 != ab>>8 {
				return false
			}
		}
	}
	return true
}

// TestTurnFromEXIF: every EXIF orientation is a quarter-turn count plus an
// optional mirror, in the order the boxes compose them (turn, then mirror).
func TestTurnFromEXIF(t *testing.T) {
	for _, tc := range []struct {
		orientation int
		angle       int
		mirror      int
	}{
		{1, 0, mirrorNone},
		{2, 0, mirrorLeftRight},
		{3, 2, mirrorNone},
		{4, 0, mirrorTopBottom},
		{5, 1, mirrorTopBottom},
		{6, 3, mirrorNone},
		{7, 3, mirrorTopBottom},
		{8, 1, mirrorNone},
	} {
		got := turnFromEXIF(tc.orientation)
		if got.angle != tc.angle || got.mirror != tc.mirror {
			t.Errorf("orientation %d: turn = %+v, want angle %d mirror %d",
				tc.orientation, got, tc.angle, tc.mirror)
		}
	}
	if got := turnFromEXIF(0); got.angle != 0 || got.mirror != mirrorNone {
		t.Errorf("orientation 0: turn = %+v, want the identity", got)
	}
	if got := turnFromEXIF(9); got.angle != 0 || got.mirror != mirrorNone {
		t.Errorf("orientation 9: turn = %+v, want the identity", got)
	}
}

// TestRotatePlanesMatchesOriented: turning the planes gives exactly the
// pixels the RGBA-based oriented() gives, for every orientation that turns.
func TestRotatePlanesMatchesOriented(t *testing.T) {
	for _, orientation := range []int{2, 3, 4, 5, 6, 7, 8} {
		src := testYCbCr(8, 6)
		got := rotatePlanes(src, turnFromEXIF(orientation))
		want := oriented(src, orientation)
		if !samePixels(got, want) {
			t.Errorf("orientation %d: plane rotation differs from oriented()", orientation)
		}
	}
}

// TestRotatePlanesGray: a monochrome picture turns on its own plane too.
func TestRotatePlanesGray(t *testing.T) {
	src := image.NewGray(image.Rect(0, 0, 8, 6))
	for i := range src.Pix {
		src.Pix[i] = uint8(i*7 + 3)
	}
	for _, orientation := range []int{2, 3, 4, 5, 6, 7, 8} {
		got := rotatePlanes(src, turnFromEXIF(orientation))
		want := oriented(src, orientation)
		if !samePixels(got, want) {
			t.Errorf("orientation %d: gray plane rotation differs from oriented()", orientation)
		}
	}
}

// TestRotatePlanesKeepsColourPlanes: the turned picture is still its colour
// planes — a YCbCr stays a YCbCr, a Gray stays a Gray — never an RGBA copy.
func TestRotatePlanesKeepsColourPlanes(t *testing.T) {
	rotated := rotatePlanes(testYCbCr(8, 6), turnFromEXIF(6))
	if _, ok := rotated.(*image.YCbCr); !ok {
		t.Errorf("rotating a YCbCr gave %T, want *image.YCbCr", rotated)
	}
	g := image.NewGray(image.Rect(0, 0, 8, 6))
	rotatedGray := rotatePlanes(g, turnFromEXIF(6))
	if _, ok := rotatedGray.(*image.Gray); !ok {
		t.Errorf("rotating a Gray gave %T, want *image.Gray", rotatedGray)
	}
	// The identity turn gives the picture back untouched.
	src := testYCbCr(8, 6)
	if got := rotatePlanes(src, turn{}); got != src {
		t.Errorf("identity turn gave %T %p, want the same picture %p", got, got, src)
	}
}

// TestRotatePlanesAllocation: turning a 4-megapixel 4:2:0 picture by a
// quarter turn allocates its planes once (about 6 MB), not an RGBA copy of
// it (16 MB) on top.
func TestRotatePlanesAllocation(t *testing.T) {
	src := testYCbCr(2048, 2048)
	runtime.GC()
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	got := rotatePlanes(src, turnFromEXIF(6))
	runtime.ReadMemStats(&after)
	if got.Bounds().Dx() != 2048 || got.Bounds().Dy() != 2048 {
		t.Fatalf("rotated bounds = %v, want 2048x2048 swapped", got.Bounds())
	}
	// Keep the result alive across the measurement.
	runtime.KeepAlive(got)
	delta := after.TotalAlloc - before.TotalAlloc
	const planeBytes = 2048 * 2048 * 3 / 2 // Y + Cb + Cr, 4:2:0
	if delta > planeBytes+(4<<20) {
		t.Errorf("rotation allocated %d bytes, want at most the planes' %d plus slack", delta, planeBytes)
	}
}

// TestCleanAperture: the aperture arithmetic of the clap box, as the
// decoder library computes it — fractions as signed values, exact divisions
// only, the rectangle inside the picture.
func TestCleanAperture(t *testing.T) {
	for _, tc := range []struct {
		name   string
		clap   [8]uint32
		w, h   int
		x, y   int
		cw, ch int
		ok     bool
	}{
		// The x265 pictures: 64x64 coded, aperture 64x48 at (0,0) — the
		// vertical offset -16/2 cancels the centring term.
		{"x265", [8]uint32{64, 1, 48, 1, 0, 2, 0xFFFFFFF0, 2}, 64, 64, 0, 0, 64, 48, true},
		// Off the chroma grid: 62x48 at (1,0).
		{"offgrid", [8]uint32{62, 1, 48, 1, 0, 2, 0xFFFFFFF0, 2}, 64, 64, 1, 0, 62, 48, true},
		// The whole picture: no crop.
		{"full", [8]uint32{64, 1, 64, 1, 0, 1, 0, 1}, 64, 64, 0, 0, 64, 64, true},
		// An aperture outside the picture is refused.
		{"outside", [8]uint32{100, 1, 48, 1, 0, 1, 0, 1}, 64, 64, 0, 0, 0, 0, false},
		// A fraction that does not divide exactly is refused.
		{"inexact", [8]uint32{65, 2, 48, 1, 0, 1, 0, 1}, 64, 64, 0, 0, 0, 0, false},
	} {
		x, y, cw, ch, ok := cleanAperture(tc.clap, tc.w, tc.h)
		if ok != tc.ok || x != tc.x || y != tc.y || cw != tc.cw || ch != tc.ch {
			t.Errorf("%s: cleanAperture = (%d,%d %dx%d %v), want (%d,%d %dx%d %v)",
				tc.name, x, y, cw, ch, ok, tc.x, tc.y, tc.cw, tc.ch, tc.ok)
		}
	}
}

// iccWithColorants builds a minimal ICC profile holding the three colorant
// tags, as the test pictures carry them.
func iccWithColorants(t *testing.T, r, g, b [3]float64) []byte {
	t.Helper()
	s15f16 := func(v float64) []byte {
		out := make([]byte, 4)
		binary.BigEndian.PutUint32(out, uint32(int32(v*65536)))
		return out
	}
	xyzTag := func(c [3]float64) []byte {
		out := append([]byte("XYZ "), 0, 0, 0, 0)
		for _, v := range c {
			out = append(out, s15f16(v)...)
		}
		return out
	}
	tags := []struct {
		sig     string
		payload []byte
	}{
		{"rXYZ", xyzTag(r)},
		{"gXYZ", xyzTag(g)},
		{"bXYZ", xyzTag(b)},
	}
	n := len(tags)
	table := make([]byte, 4)
	binary.BigEndian.PutUint32(table, uint32(n))
	data := []byte{}
	offset := 128 + 4 + 12*n
	for _, tag := range tags {
		entry := make([]byte, 12)
		copy(entry, tag.sig)
		binary.BigEndian.PutUint32(entry[4:8], uint32(offset+len(data)))
		binary.BigEndian.PutUint32(entry[8:12], uint32(len(tag.payload)))
		table = append(table, entry...)
		data = append(data, tag.payload...)
		for len(data)%4 != 0 {
			data = append(data, 0)
		}
	}
	header := make([]byte, 128)
	binary.BigEndian.PutUint32(header, uint32(128+len(table)+len(data)))
	copy(header[36:40], "acsp")
	return append(append(header, table...), data...)
}

// TestICCIsDisplayP3: a profile whose colorants are Display P3's is
// detected, whether they are written against D65 or adapted to D50; sRGB's
// are not; garbage is not.
func TestICCIsDisplayP3(t *testing.T) {
	p3d65 := iccWithColorants(t,
		[3]float64{0.486572265625, 0.228973388671875, 0},
		[3]float64{0.2656707763671875, 0.691741943359375, 0.0451202392578125},
		[3]float64{0.198211669921875, 0.07928466796875, 1.0439453125})
	if !iccIsDisplayP3(p3d65) {
		t.Errorf("Display P3 (D65 colorants) not detected")
	}
	// The same primaries adapted to the D50 illuminant, as real profiles
	// write them.
	p3d50 := iccWithColorants(t,
		[3]float64{0.5151, 0.2412, -0.0010},
		[3]float64{0.2919, 0.6922, 0.0419},
		[3]float64{0.1572, 0.0666, 0.7845})
	if !iccIsDisplayP3(p3d50) {
		t.Errorf("Display P3 (D50-adapted colorants) not detected")
	}
	srgb := iccWithColorants(t,
		[3]float64{0.412384033203125, 0.212646484375, 0.0193328857421875},
		[3]float64{0.357574462890625, 0.7151641845703125, 0.1191864013671875},
		[3]float64{0.18048095703125, 0.0721893310546875, 0.950531005859375})
	if iccIsDisplayP3(srgb) {
		t.Errorf("an sRGB profile detected as Display P3")
	}
	if iccIsDisplayP3([]byte("not a profile")) {
		t.Errorf("garbage detected as Display P3")
	}
	if iccIsDisplayP3(nil) {
		t.Errorf("no profile detected as Display P3")
	}
}

// TestRotatePlanesNRGBA64: an interleaved picture turns by permuting its
// pixels, and stays the same type.
func TestRotatePlanesNRGBA64(t *testing.T) {
	src := image.NewNRGBA64(image.Rect(0, 0, 8, 6))
	for i := 0; i < len(src.Pix); i += 8 {
		v := uint16(i * 7)
		src.Pix[i] = uint8(v >> 8)
		src.Pix[i+1] = uint8(v)
		src.Pix[i+2] = uint8(v >> 8)
		src.Pix[i+3] = uint8(v)
		src.Pix[i+4] = uint8(v >> 8)
		src.Pix[i+5] = uint8(v)
		src.Pix[i+6] = 0xFF
		src.Pix[i+7] = 0xFF
	}
	for _, orientation := range []int{2, 3, 4, 5, 6, 7, 8} {
		got := rotatePlanes(src, turnFromEXIF(orientation))
		if _, ok := got.(*image.NRGBA64); !ok {
			t.Fatalf("orientation %d: rotating an NRGBA64 gave %T", orientation, got)
		}
		want := oriented(src, orientation)
		if !samePixels(got, want) {
			t.Errorf("orientation %d: NRGBA64 rotation differs from oriented()", orientation)
		}
	}
}
