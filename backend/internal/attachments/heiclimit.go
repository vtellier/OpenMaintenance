package attachments

import (
	"fmt"

	"github.com/vtellier/OpenMaintenance/internal/apierror"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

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
	// per channel: every one in a HEIC, whose decoder answers them as eight
	// bytes a pixel, and in an AVIF one with full colour or transparency.
	maxPhotoPixelsHighDepth = 14_000_000
)

// photoPixelsReason is the refusal of a photo over the pixel limit. The
// number comes from the limit itself, so the message cannot drift from it.
func photoPixelsReason(limit int) *apierror.Error {
	return apierror.New(generated.ErrorCodePhotoTooManyPixels,
		fmt.Sprintf("the photo has more than %d megapixels", limit/1_000_000), apierror.Params{"max": limit / 1_000_000})
}

// pictureKind is what the coded pictures of a file are made of, which sets
// its pixel limit. The zero value is 8 bits per channel and 4:2:0.
type pictureKind struct {
	highDepth  bool
	fullColour bool
	alpha      bool
}

// heicLimit is the pixel limit of a HEIC of this kind.
func (k pictureKind) heicLimit() int {
	switch {
	case k.highDepth:
		return maxPhotoPixelsHighDepth
	case k.fullColour && k.alpha:
		return maxPhotoPixelsFullColourAlpha
	}
	return maxPhotoPixels
}

// avifLimit is the pixel limit of an AVIF of this kind: its decoder keeps
// deeper pictures in their planes, at two bytes a sample.
func (k pictureKind) avifLimit() int {
	switch {
	case k.highDepth && (k.fullColour || k.alpha):
		return maxPhotoPixelsHighDepth
	case k.fullColour && k.alpha:
		return maxPhotoPixelsFullColourAlpha
	}
	return maxPhotoPixels
}
