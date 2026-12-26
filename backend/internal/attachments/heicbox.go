package attachments

// Issue #363, slice 3: the geometry boxes of a HEIF file — clap, irot,
// imir — are the authority for how the picture is turned and cropped, and
// the decoder libraries leave applying them to the caller (h265 applies only
// a clean aperture that falls on the chroma grid, and never irot or imir
// without its AutoRotate option, which forces an RGBA copy).

// heifGeometry is the geometry the primary item of a HEIF file declares.
// A nil field is a box the file does not carry.
type heifGeometry struct {
	clap *[8]uint32
	irot *int // quarter-turns anti-clockwise, 0 to 3
	imir *int // axis: 0 top-bottom, 1 left-right
}

// turn answers the turn the irot and imir boxes describe, or the one the EXIF
// orientation describes when the file carries neither.
func (g heifGeometry) turn(exif []byte) turn {
	if g.irot == nil && g.imir == nil {
		if len(exif) == 0 {
			return turn{}
		}
		return turnFromEXIF(exifOrientation(exif))
	}
	t := turn{}
	if g.irot != nil {
		t.angle = *g.irot
	}
	if g.imir != nil {
		switch *g.imir {
		case 0:
			t.mirror = mirrorTopBottom
		case 1:
			t.mirror = mirrorLeftRight
		}
	}
	return t
}
