package attachments

import "fmt"

// Issue #363 (doc/file-storage.md, "Validation & limits"; ADR 0016): the
// pixel limits of a HEIC or AVIF upload, set by the memory a conversion may
// add — 300 MB — for each kind of picture, and measured
// (heicmemory_test.go). The kind is read from the coded headers before
// anything is decoded.

const (
	// maxPhotoPixels is the most pixels a photo may declare: 50
	// megapixels. Exactly 50 megapixels is inside the limit.
	maxPhotoPixels = 50_000_000
	// maxPhotoPixelsFullColourAlpha is the limit of a picture with both
	// transparency and colour kept at more than a quarter of its pixels
	// (4:2:2, 4:4:4), which no phone writes.
	maxPhotoPixelsFullColourAlpha = 30_000_000
	// maxPhotoPixelsHighDepth is the limit of a picture of more than 8 bits
	// per channel.
	maxPhotoPixelsHighDepth = 14_000_000
)

// photoPixelsReason is the refusal of a photo over the pixel limit. The
// number comes from the limit itself, so the message cannot drift from it.
func photoPixelsReason(limit int) string {
	return fmt.Sprintf("the photo has more than %d megapixels", limit/1_000_000)
}

// pictureKind is what the coded pictures of a file are made of, which sets
// its pixel limit. The zero value is 8 bits per channel and 4:2:0.
type pictureKind struct {
	highDepth  bool
	fullColour bool
	alpha      bool
}

func (k pictureKind) limit() int {
	switch {
	case k.highDepth:
		return maxPhotoPixelsHighDepth
	case k.fullColour && k.alpha:
		return maxPhotoPixelsFullColourAlpha
	}
	return maxPhotoPixels
}
