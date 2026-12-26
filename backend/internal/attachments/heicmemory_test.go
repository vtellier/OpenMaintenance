package attachments

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"image"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"github.com/gen2brain/h265/heic"
)

// Issue #363, slice 3b (ADR 0016): the memory a HEIC conversion adds,
// measured at the pixel limits of each kind of picture, and beyond a lowered
// limit to show it is needed — rotated and not. The figure is the peak RSS of
// the whole process, read from /usr/bin/time -v ("Maximum resident set
// size"), as the issue's own measurements were taken.
//
// Skipped unless OM_HEIC_MEMORY names a case:
//
//	OM_HEIC_MEMORY=generate go test -tags noasm -run TestHEICConversionMemory -v ./internal/attachments/
//	    builds the pictures into the user's cache directory, in their own
//	    run so the encoder's memory stays out of the measurements;
//	OM_HEIC_MEMORY=<case> /usr/bin/time -v go test -tags noasm -run TestHEICConversionMemory -v ./internal/attachments/
//	    converts one picture and reports the peak (build the test binary
//	    with go test -c and time that, so the go command is left out).
//
// The cases are the keys of heicMemoryCases. The pictures carry an EXIF
// orientation of 6, applied through the same rotatePlanes an irot box
// would use; the unrotated cases patch it to 1 in memory.

const heicMemoryCacheDir = "openmaintenance-heic-memory"

// heicMemoryCases are the pictures the measurement uses, by case name: width
// x height, whether the check refuses the picture (its conversion is then
// measured all the same), whether it is turned, and the picture file.
var heicMemoryCases = map[string]struct {
	w, h int
	// over names a measurement of a conversion the check refuses.
	over    bool
	rotated bool
	fileKey string
}{
	"8bit":                    {10000, 5000, false, false, "8bit-50mp"},
	"8bit-rotated":            {10000, 5000, false, true, "8bit-50mp"},
	"444-rotated":             {10000, 5000, false, true, "8bit-444-50mp"},
	"422-rotated":             {10000, 5000, false, true, "8bit-422-50mp"},
	"alpha-rotated":           {10000, 5000, false, true, "8bit-alpha-50mp"},
	"444-alpha-rotated":       {10000, 3000, false, true, "8bit-444-alpha-limit"},
	"10bit":                   {5000, 2800, false, false, "10bit-limit"},
	"10bit-rotated":           {5000, 2800, false, true, "10bit-limit"},
	"10bit-444-rotated":       {5000, 2800, false, true, "10bit-444-limit"},
	"10bit-alpha-rotated":     {5000, 2800, false, true, "10bit-alpha-limit"},
	"10bit-444-alpha-rotated": {5000, 2800, false, true, "10bit-444-alpha-limit"},
	// What the lowered limits protect against.
	"444-alpha-50mp-rotated": {10000, 5000, true, true, "8bit-444-alpha-50mp"},
	"10bit-50mp-rotated":     {10000, 5000, true, true, "10bit-50mp"},
}

// heicMemoryNclx is the colour description the encoder writes — full-range
// BT.601 — and the same box with the matrix code patched to BT.709, which
// makes the conversion apply the matrix and allocate its output planes.
var (
	heicMemoryNclx      = []byte("nclx\x00\x01\x00\x0d\x00\x06\x80")
	heicMemoryNclxBT709 = []byte("nclx\x00\x01\x00\x0d\x00\x01\x80")
)

func heicMemoryDir(t *testing.T) string {
	t.Helper()
	dir, err := os.UserCacheDir()
	if err != nil {
		t.Fatalf("cache dir: %v", err)
	}
	return filepath.Join(dir, heicMemoryCacheDir)
}

// heicMemoryTIFF answers a minimal little-endian TIFF payload whose only tag
// is the orientation, as exifOrientation reads it.
func heicMemoryTIFF(orientation uint16) []byte {
	b := make([]byte, 26)
	copy(b[0:2], "II")
	binary.LittleEndian.PutUint16(b[2:4], 42)
	binary.LittleEndian.PutUint32(b[4:8], 8)
	binary.LittleEndian.PutUint16(b[8:10], 1) // one IFD entry
	entry := b[10:22]
	binary.LittleEndian.PutUint16(entry[0:2], 0x0112)
	binary.LittleEndian.PutUint16(entry[2:4], 3) // SHORT
	binary.LittleEndian.PutUint32(entry[4:8], 1)
	binary.LittleEndian.PutUint16(entry[8:10], orientation)
	return b
}

// heicMemoryGradient answers a w x h 4:2:0 picture with a smooth gradient,
// cheap to encode and small, which the memory of a decode does not depend
// on.
func heicMemoryGradient(w, h int) *image.YCbCr {
	img := image.NewYCbCr(image.Rect(0, 0, w, h), image.YCbCrSubsampleRatio420)
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Y[y*img.YStride+x] = uint8(x * 255 / w)
		}
	}
	for i := range img.Cb {
		img.Cb[i] = 128
		img.Cr[i] = 128
	}
	return img
}

// heicMemoryTransparent answers a w x h picture with a gradient and a
// half-transparent alpha, so the file carries an alpha item.
func heicMemoryTransparent(w, h int) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			o := y*img.Stride + x*4
			img.Pix[o], img.Pix[o+1], img.Pix[o+2] = uint8(x*255/w), 128, 128
			img.Pix[o+3] = uint8(128 + y*127/h)
		}
	}
	return img
}

// TestHEICConversionMemory measures the memory of one conversion, or builds
// the pictures, as OM_HEIC_MEMORY says. See the comment above.
func TestHEICConversionMemory(t *testing.T) {
	mode := os.Getenv("OM_HEIC_MEMORY")
	if mode == "" {
		t.Skip("OM_HEIC_MEMORY not set; see the comment above TestHEICConversionMemory")
	}
	dir := heicMemoryDir(t)

	if mode == "generate" {
		if err := os.MkdirAll(dir, 0755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
		for key, c := range map[string]struct {
			w, h   int
			depth  int
			chroma heic.ChromaFormat
			alpha  bool
		}{
			"8bit-50mp":             {10000, 5000, 8, heic.Chroma420, false},
			"8bit-444-50mp":         {10000, 5000, 8, heic.Chroma444, false},
			"8bit-422-50mp":         {10000, 5000, 8, heic.Chroma422, false},
			"8bit-alpha-50mp":       {10000, 5000, 8, heic.Chroma420, true},
			"8bit-444-alpha-50mp":   {10000, 5000, 8, heic.Chroma444, true},
			"8bit-444-alpha-limit":  {10000, 3000, 8, heic.Chroma444, true},
			"10bit-limit":           {5000, 2800, 10, heic.Chroma420, false},
			"10bit-444-limit":       {5000, 2800, 10, heic.Chroma444, false},
			"10bit-alpha-limit":     {5000, 2800, 10, heic.Chroma420, true},
			"10bit-444-alpha-limit": {5000, 2800, 10, heic.Chroma444, true},
			"10bit-50mp":            {10000, 5000, 10, heic.Chroma420, false},
		} {
			path := filepath.Join(dir, key+".heic")
			if info, err := os.Stat(path); err == nil && info.Size() > 0 {
				t.Logf("kept %s: %d bytes", key, info.Size())
				continue
			}
			start := time.Now()
			f, err := os.Create(path)
			if err != nil {
				t.Fatalf("create %s: %v", path, err)
			}
			var picture image.Image = heicMemoryGradient(c.w, c.h)
			if c.alpha {
				picture = heicMemoryTransparent(c.w, c.h)
			}
			err = heic.Encode(f, picture, heic.EncodeOptions{
				Chroma:   c.chroma,
				Quality:  30,
				BitDepth: c.depth,
				Exif:     heicMemoryTIFF(6),
			})
			if cerr := f.Close(); err == nil {
				err = cerr
			}
			if err != nil {
				t.Fatalf("encode %s: %v", key, err)
			}
			if info, _ := os.Stat(path); info != nil {
				t.Logf("generated %s: %dx%d depth %d, %d bytes, %s", key, c.w, c.h, c.depth, info.Size(), time.Since(start).Round(time.Second))
			}
		}
		return
	}

	c, ok := heicMemoryCases[mode]
	if !ok {
		t.Fatalf("unknown OM_HEIC_MEMORY case %q", mode)
	}
	data, err := os.ReadFile(filepath.Join(dir, c.fileKey+".heic"))
	if err != nil {
		t.Fatalf("read picture (run OM_HEIC_MEMORY=generate first): %v", err)
	}
	if !c.rotated {
		// Patch the baked-in orientation 6 to 1: upright, no turn.
		from, to := heicMemoryTIFF(6), heicMemoryTIFF(1)
		if n := bytes.Count(data, from); n != 1 {
			t.Fatalf("orientation payload found %d times, want 1", n)
		}
		data = bytes.Replace(data, from, to, 1)
	}

	// The encoder writes full-range BT.601, which would go to the JPEG
	// encoder untouched: declared BT.709, the conversion allocates its
	// output planes, the worst case.
	data = bytes.ReplaceAll(data, heicMemoryNclx, heicMemoryNclxBT709)

	start := time.Now()
	var out []byte
	if c.over {
		// What the lowered limit protects against: the conversion at 50 MP.
		out, _, err = convertHEICAtLimit(data, "photo.heic", maxPhotoPixels+maxPhotoPixels/codedPadding)
	} else {
		out, _, err = convertHEIC(data, "photo.heic")
	}
	if err != nil {
		t.Fatalf("convert: %v", err)
	}
	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	t.Logf("case %s: %dx%d rotated=%v: jpeg %d bytes in %s, heap alloc %d MB sys %d MB (peak RSS is /usr/bin/time -v's figure)",
		mode, c.w, c.h, c.rotated, len(out), time.Since(start).Round(time.Millisecond),
		m.HeapAlloc>>20, m.HeapSys>>20)
	fmt.Println("memory case done:", mode)
}
