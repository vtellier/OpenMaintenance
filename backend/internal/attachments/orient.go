package attachments

import (
	"encoding/binary"
	"image"
	"io"
)

// Issue #317, slice 2 (ADR 0015): a small copy of a photo no longer carries
// the orientation a phone wrote in it, so the server reads the orientation
// from the photo itself — a few bytes of a JPEG — and applies it to the copy.

// exifOrientationTag is the EXIF tag holding the orientation.
const exifOrientationTag = 0x0112

// maxOrientationHeader caps how much of a JPEG jpegOrientation reads while
// looking for its EXIF segment: the orientation lives in the first segments,
// and a file that puts nothing readable there is read as orientation 1.
const maxOrientationHeader = 1 << 20

// jpegOrientation reads the EXIF orientation of a JPEG from its leading
// bytes, scanning the marker segments up to the image data for an APP1
// segment that carries EXIF. It answers 1 (no orientation) for anything it
// cannot read: not a JPEG, no EXIF, a malformed one, an orientation outside
// 1..8. Only a SHORT orientation tag is read, as the EXIF spec defines it.
func jpegOrientation(r io.Reader) int {
	lr := io.LimitReader(r, maxOrientationHeader)
	soi := make([]byte, 2)
	if _, err := io.ReadFull(lr, soi); err != nil || soi[0] != 0xFF || soi[1] != 0xD8 {
		return 1
	}
	for {
		// A marker: any number of 0xFF fill bytes, then the marker code.
		b := make([]byte, 1)
		if _, err := io.ReadFull(lr, b); err != nil {
			return 1
		}
		if b[0] != 0xFF {
			return 1
		}
		for b[0] == 0xFF {
			if _, err := io.ReadFull(lr, b); err != nil {
				return 1
			}
		}
		marker := b[0]
		switch {
		case marker == 0xD9 || marker == 0xDA: // EOI, SOS: the image data starts
			return 1
		case marker == 0x01 || marker >= 0xD0 && marker <= 0xD8: // standalone markers
			continue
		}
		lb := make([]byte, 2)
		if _, err := io.ReadFull(lr, lb); err != nil {
			return 1
		}
		length := int(binary.BigEndian.Uint16(lb))
		if length < 2 {
			return 1
		}
		payload := make([]byte, length-2)
		if _, err := io.ReadFull(lr, payload); err != nil {
			return 1
		}
		if marker == 0xE1 && len(payload) >= 6 && string(payload[:6]) == "Exif\x00\x00" {
			return exifOrientation(payload[6:])
		}
	}
}

// exifOrientation reads the orientation tag of a TIFF block (the payload of
// an EXIF APP1 segment after its "Exif\0\0" prefix). It answers 1 for
// anything malformed.
func exifOrientation(tiff []byte) int {
	if len(tiff) < 8 {
		return 1
	}
	var order binary.ByteOrder
	switch string(tiff[:2]) {
	case "II":
		order = binary.LittleEndian
	case "MM":
		order = binary.BigEndian
	default:
		return 1
	}
	if order.Uint16(tiff[2:4]) != 42 {
		return 1
	}
	ifdOff := int(order.Uint32(tiff[4:8]))
	if ifdOff < 0 || ifdOff+2 > len(tiff) {
		return 1
	}
	ifd := tiff[ifdOff:]
	count := int(order.Uint16(ifd[:2]))
	for i := 0; i < count; i++ {
		off := 2 + 12*i
		if off+12 > len(ifd) {
			return 1
		}
		entry := ifd[off : off+12]
		if order.Uint16(entry[0:2]) != exifOrientationTag {
			continue
		}
		// The orientation is a SHORT; its value sits in the first two bytes
		// of the four-byte value field, in the TIFF byte order.
		if order.Uint16(entry[2:4]) != 3 || order.Uint32(entry[4:8]) < 1 {
			return 1
		}
		v := int(order.Uint16(entry[8:10]))
		if v < 1 || v > 8 {
			return 1
		}
		return v
	}
	return 1
}

// oriented returns img turned the way up the EXIF orientation says: mirrored
// or rotated as values 2 to 8 describe, which for 5 to 8 swaps its width and
// height. Any other value leaves img as it is.
func oriented(img image.Image, orientation int) image.Image {
	if orientation < 2 || orientation > 8 {
		return img
	}
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	if w == 0 || h == 0 {
		return img
	}
	dw, dh := w, h
	if orientation >= 5 {
		dw, dh = h, w
	}
	dst := image.NewRGBA(image.Rect(0, 0, dw, dh))
	for y := 0; y < dh; y++ {
		for x := 0; x < dw; x++ {
			var sx, sy int
			switch orientation {
			case 2: // mirrored horizontally
				sx, sy = w-1-x, y
			case 3: // rotated 180
				sx, sy = w-1-x, h-1-y
			case 4: // mirrored vertically
				sx, sy = x, h-1-y
			case 5: // transposed
				sx, sy = y, x
			case 6: // rotated 90 clockwise
				sx, sy = y, h-1-x
			case 7: // transversed
				sx, sy = w-1-y, h-1-x
			case 8: // rotated 270 clockwise
				sx, sy = w-1-y, x
			}
			dst.Set(x, y, img.At(b.Min.X+sx, b.Min.Y+sy))
		}
	}
	return dst
}
