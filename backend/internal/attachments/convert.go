package attachments

import (
	"bytes"
	"image"
	"image/jpeg"
	"path/filepath"
	"runtime"
	"strings"
)

// Issue #363 (ADR 0016): the end of a conversion, shared by HEIC and AVIF —
// from the decoded planes to the stored JPEG.

// photoJPEGQuality is the quality the JPEG of a converted photo is encoded at.
const photoJPEGQuality = 90

// colourInfo is the colour a file declares for its samples.
type colourInfo struct {
	primaries uint16
	matrix    uint16
	fullRange bool
	icc       []byte
}

// encodeConverted answers the JPEG of a decoded picture and the name to keep,
// its extension changed to .jpg. The clean aperture is applied as a view,
// the colour is converted to what the JPEG carries, and only then is the
// picture turned: the planes are smallest then. What each step leaves behind
// is collected before the next one allocates.
func encodeConverted(img image.Image, colour colourInfo, geo heifGeometry, exif []byte, originalName string) ([]byte, string, error) {
	if geo.clap != nil {
		b := img.Bounds()
		if x, y, w, h, ok := cleanAperture(*geo.clap, b.Dx(), b.Dy()); ok &&
			(x != 0 || y != 0 || w != b.Dx() || h != b.Dy()) {
			img = cropPlanes(img, b.Min.X+x, b.Min.Y+y, w, h)
		}
	}

	img = jpegImage(img, colour)
	runtime.GC()
	img = rotatePlanes(img, geo.turn(exif))
	runtime.GC()

	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: photoJPEGQuality}); err != nil {
		return nil, "", refusal{ErrUnreadable, photoUnreadableReason}
	}
	return buf.Bytes(), strings.TrimSuffix(originalName, filepath.Ext(originalName)) + ".jpg", nil
}
