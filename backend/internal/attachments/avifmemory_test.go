package attachments

import (
	"bytes"
	"os"
	"testing"
	"time"
)

// Issue #363 (ADR 0016): the memory an AVIF conversion adds, measured as the
// HEIC one is (heicmemory_test.go): the peak RSS of the whole process, read
// from /usr/bin/time -v. No Go encoder writes 4:4:4 or 10-bit AVIF, so the
// picture is made by another one and named by OM_AVIF_MEMORY, without which
// the test is skipped:
//
//	ffmpeg -f lavfi -i color=gray:s=10000x5000 -frames:v 1 -pix_fmt yuv420p \
//	    -c:v libaom-av1 -still-picture 1 -cpu-used 8 /tmp/large.avif
//	go test -tags noasm -c -o /tmp/attachments.test ./internal/attachments/
//	OM_AVIF_MEMORY=/tmp/large.avif /usr/bin/time -v /tmp/attachments.test -test.run AVIFConversionMemory -test.v
//
// The worst case is converted: a quarter turn, and a BT.709 matrix so the
// colour planes are rewritten. A picture over its limit is converted all the
// same, at 50 megapixels at most, to show what the limit protects against.
func TestAVIFConversionMemory(t *testing.T) {
	path := os.Getenv("OM_AVIF_MEMORY")
	if path == "" {
		t.Skip("OM_AVIF_MEMORY not set; see the comment above TestAVIFConversionMemory")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read picture: %v", err)
	}
	// The codes of full-range and limited BT.601 become BT.709's.
	for _, c := range []struct{ from, to string }{
		{"\x00\x06\x80", "\x00\x01\x80"},
		{"\x00\x06\x00", "\x00\x01\x00"},
	} {
		if i := bytes.Index(data, []byte("nclx")); i >= 0 && string(data[i+8:i+11]) == c.from {
			copy(data[i+8:], c.to)
		}
	}

	start := time.Now()
	f, limit, err := checkAVIF(data)
	verdict := "accepted"
	if err != nil {
		verdict = "refused: " + err.Error()
		var ok bool
		if f, ok = parseHEIF(data); !ok {
			t.Fatalf("parse: %v", err)
		}
		limit = maxPhotoPixels + maxPhotoPixels/codedPadding
	}
	f.props = append(f.props, heifProperty{"irot", []byte{1}})
	primary := f.items[f.primary]
	primary.props = append(primary.props, len(f.props)-1)

	out, _, err := convertAVIFAtLimit(f, "photo.avif", limit)
	if err != nil {
		t.Fatalf("convert: %v", err)
	}
	t.Logf("case %s: jpeg %d bytes in %s, %s", path, len(out), time.Since(start).Round(time.Millisecond), verdict)
}
