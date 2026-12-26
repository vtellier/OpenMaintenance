package attachments

import (
	"bytes"
	"encoding/binary"
	"io"
	"log"
	"runtime/debug"

	"github.com/gen2brain/h265/heic"
)

// Issue #363, slices 2 and 3 (doc/file-storage.md, "HEIC and AVIF photos";
// ADR 0016): a HEIC photo is accepted on the photo routes and converted to a
// JPEG on upload, in this module where the other rules of attachments live
// (ADR 0004). Go's own sniffing answers application/octet-stream for a
// HEIC, so the ftyp box is read itself: its major brand, and its compatible
// brands when the major one is generic. The main picture only is decoded,
// with github.com/gen2brain/h265, to its own colour planes rather than to
// RGB — the memory a conversion may take is bounded in the next slice — on
// the request's goroutine, one thread, under the small copies' lock, and a
// panic in the decoder becomes the refusal rather than a stopped server.
// The geometry boxes (clap, irot, imir) are the authority for how the
// picture is cropped and turned, the EXIF orientation only a fallback; the
// colour the file declares — matrix, range, Display P3, bit depth, alpha —
// is converted to the JPEG's full-range BT.601 8-bit sRGB, transparency
// composited on white. The JPEG is written at quality 90, and the original
// name keeps its extension changed to .jpg.

const (
	// maxFTYPBox caps how much of an ftyp box is read to classify an
	// upload: the brands live in its first bytes, and a box larger than
	// this is not a photo's.
	maxFTYPBox = 1 << 12
)

// heifCoding is what an upload's ftyp box says its coding is.
type heifCoding int

const (
	// notHEIF is no ftyp box, or a brand that is not a HEIF one.
	notHEIF heifCoding = iota
	// heifHEVC is a HEVC-coded HEIF: a HEIC photo, converted to a JPEG.
	heifHEVC
	// heifAV1 is an AV1-coded HEIF: an AVIF photo (accepted in the next
	// slice; refused until then).
	heifAV1
	// heifOther is a HEIF file coded with neither HEVC nor AV1: refused.
	heifOther
)

// isHEVCBrand reports whether the ftyp brand names a HEVC-coded HEIF, as
// the decoder registers those brands with image.Decode.
func isHEVCBrand(brand string) bool {
	switch brand {
	case "heic", "heix", "heim", "heis", "hevc", "hevx", "hevm", "hevs":
		return true
	}
	return false
}

// readFTYP classifies the upload's ftyp box, reading more of src when the
// box reaches past head, and answers the coding plus every byte read so
// far — the conversion needs them again.
func readFTYP(src io.Reader, head []byte) (heifCoding, []byte) {
	if len(head) < 16 || string(head[4:8]) != "ftyp" {
		return notHEIF, head
	}
	n := int(binary.BigEndian.Uint32(head[0:4]))
	if n < 16 {
		return notHEIF, head
	}
	if n > maxFTYPBox {
		n = maxFTYPBox
	}
	consumed := head
	if n > len(consumed) {
		extra := make([]byte, n-len(consumed))
		if _, err := io.ReadFull(src, extra); err != nil {
			return notHEIF, consumed
		}
		consumed = append(consumed, extra...)
	}
	return classifyFTYP(consumed[:n]), consumed
}

// classifyFTYP answers what the ftyp box in b codes: its major brand, and
// its compatible brands when the major one is generic (mif1, msf1). A HEVC
// brand wins over an AV1 one among the compatible brands.
func classifyFTYP(b []byte) heifCoding {
	switch major := string(b[8:12]); {
	case isHEVCBrand(major):
		return heifHEVC
	case major == "avif" || major == "avis":
		return heifAV1
	case major == "mif1" || major == "msf1":
		// Generic: the compatible brands say.
	default:
		return notHEIF
	}
	coding := heifOther
	for i := 16; i+4 <= len(b); i += 4 {
		brand := string(b[i : i+4])
		if isHEVCBrand(brand) {
			return heifHEVC
		}
		if brand == "avif" || brand == "avis" {
			coding = heifAV1
		}
	}
	return coding
}

// convertHEIC decodes the HEVC-coded HEIF in data — its main picture only —
// and answers the JPEG to store for it and the original name to keep, its
// extension changed to .jpg. The picture is decoded to its own colour
// planes, one thread on the caller's goroutine, one decoding at a time
// under the small copies' lock; a panic in the decoder becomes the refusal
// rather than a stopped server. data is changed: its video part is hidden.
//
// The geometry the file declares is applied exactly once, on the planes:
// the clean aperture — the decoder applies one that falls on the chroma
// grid, so recomputing it against the decoded size answers the whole
// picture or fails for those, and the rectangle itself for one it left to
// the caller — then the irot and imir boxes, which win over the EXIF
// orientation; the EXIF orientation is the fallback for a file that
// carries neither box. The colour the file declares is converted to what
// the JPEG carries — full-range BT.601, 8 bits, sRGB, transparency on
// white — and the JPEG is written with no metadata of its own, so the small
// copies and a download stay upright. Any failure becomes a refusal.
func convertHEIC(data []byte, originalName string) (out []byte, name string, err error) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("convert HEIC: decoder panic: %v", r)
			out, name, err = nil, "", refusal{ErrUnreadable, photoUnreadableReason}
		}
	}()

	copyMu.Lock()
	defer copyMu.Unlock()
	// The memory of a conversion goes back to the system, and none of it is
	// left for the next one to add to.
	defer debug.FreeOSMemory()

	hideMovie(data)
	// The limits are read from the headers before anything is decoded.
	limit, err := checkHEIC(data)
	if err != nil {
		return nil, "", err
	}
	return convertHEICAtLimit(data, originalName, limit)
}

// convertHEICAtLimit is convertHEIC once the file is checked: the decode,
// held to the pixel limit as a backstop, then the conversion. The memory
// measurement test calls it directly, at a limit the check would refuse, to
// measure what the limit protects against.
func convertHEICAtLimit(data []byte, originalName string, limit int) ([]byte, string, error) {
	f, ok := parseHEIF(data)
	if !ok {
		return nil, "", refusal{ErrUnreadable, photoUnreadableReason}
	}
	img, ci, err := heic.DecodeColor(bytes.NewReader(data), heic.Options{Threads: 1, ToYCbCr: true, FrameSizeLimit: limit})
	if err != nil {
		return nil, "", refusal{ErrUnreadable, photoUnreadableReason}
	}
	exif, err := heic.RawExif(bytes.NewReader(data))
	if err != nil {
		exif = nil
	}
	colour := colourInfo{primaries: ci.Primaries, matrix: ci.Matrix, fullRange: ci.FullRange, icc: ci.ICCP}
	return encodeConverted(img, colour, f.geometry(), exif, originalName)
}
