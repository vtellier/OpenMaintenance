package attachments

import (
	"github.com/gen2brain/h265/hevc"
)

// Issue #363 (ADR 0016): what is checked of a HEIC before it is decoded. A
// file comes from a member, so what a small one can ask for is bounded — one
// coded picture an item, intra-coded, in few slices — and the kind of its
// pictures, read from their parameter sets, sets the pixel limit.

const (
	// maxSlicesPerPicture bounds the slices of one coded picture: phones
	// write one, and each may cost a whole picture of work.
	maxSlicesPerPicture = 16
	// maxCodecConfig bounds the parameter sets of an item, which are read
	// again for every tile that changes them.
	maxCodecConfig = 1 << 16
	// maxNonIDRPixels is the largest picture that may be a random access
	// point other than an IDR: those may name reference pictures that do
	// not exist, which the decoder then makes up, sixteen at a time.
	maxNonIDRPixels = 1 << 20
	// codedPadding is the share of the limit, one in this many, a coded
	// picture may exceed it by.
	codedPadding = 16
)

// hevcKnownProps are the item properties the HEVC decoder implements: it
// leaves an item with any other marked essential.
var hevcKnownProps = map[string]bool{
	"ispe": true, "hvcC": true, "pixi": true, "auxC": true,
	"irot": true, "imir": true, "clap": true, "colr": true,
}

// hevcStream is what the NAL units of one file declare.
type hevcStream struct {
	kind   pictureKind
	pixels int // of the largest coded picture any parameter set declares
}

// checkHEIC answers the frame size the decoder is to be held to — the pixel
// limit the HEIC earns, and the padding of coded pictures — or its refusal.
func checkHEIC(data []byte) (int, error) {
	unreadable := refusal{ErrUnreadable, photoUnreadableReason}

	f, ok := parseHEIF(data)
	if !ok {
		return 0, unreadable
	}
	if f.overDeclared(maxPhotoPixels) {
		return 0, refusal{ErrTooLarge, photoPixelsReason(maxPhotoPixels)}
	}
	items, runs, ok := f.decodedItems(hevcKnownProps, "hvc1", "hvc2")
	if !ok {
		return 0, unreadable
	}

	var s hevcStream
	needIDR := false
	sizes := map[uint32]uint64{}
	seen := map[codedItem]bool{}
	for _, it := range items {
		if seen[it] {
			continue
		}
		seen[it] = true
		largest := s.pixels
		s.pixels = 0
		nonIDR, ok := s.item(f, it.id, it.alpha)
		if !ok {
			return 0, unreadable
		}
		sizes[it.id] = uint64(s.pixels)
		s.pixels = max(s.pixels, largest)
		needIDR = needIDR || nonIDR
	}
	if needIDR && s.pixels > maxNonIDRPixels {
		return 0, unreadable
	}

	limit := s.kind.heicLimit()
	// A coded picture is padded to whole blocks beyond the size declared.
	coded := limit + limit/codedPadding
	if f.overDeclared(limit) || s.pixels > coded {
		return 0, refusal{ErrTooLarge, photoPixelsReason(limit)}
	}
	if overWorked(items, runs, sizes) {
		return 0, unreadable
	}
	return coded, nil
}

// item checks one coded item, its NAL units split as the decoder splits them.
// nonIDR reports a picture that is not an IDR.
func (s *hevcStream) item(f *heifFile, id uint32, alpha bool) (nonIDR, ok bool) {
	s.kind.alpha = s.kind.alpha || alpha
	prop, ok := f.prop(id, "hvcC")
	if !ok || len(prop) > maxCodecConfig {
		return false, false
	}
	cfg, err := hevc.ParseConfig(prop)
	if err != nil {
		return false, false
	}
	for _, raw := range cfg.NALUnits {
		nal, ok := hevc.ParseNAL(raw)
		if !ok || nal.Type.IsVCL() || !s.parameterSet(nal) {
			return false, false
		}
	}

	data, ok := f.itemData(id)
	if !ok {
		return false, false
	}
	slices, pictures := 0, 0
	for _, nal := range hevc.SplitHVCC(data, cfg.LengthSize) {
		if nal.LayerID != 0 {
			continue
		}
		if !nal.Type.IsVCL() {
			if !s.parameterSet(nal) {
				return false, false
			}
			continue
		}
		if !nal.Type.IsIRAP() || len(nal.RBSP) == 0 {
			return false, false
		}
		nonIDR = nonIDR || !nal.Type.IsIDR()
		slices++
		if nal.RBSP[0]&0x80 != 0 { // first_slice_segment_in_pic_flag
			pictures++
		}
	}
	return nonIDR, pictures == 1 && slices <= maxSlicesPerPicture
}

// parameterSet takes in what a sequence parameter set declares; any other
// non-picture unit passes.
func (s *hevcStream) parameterSet(nal hevc.NALUnit) bool {
	if nal.Type != hevc.NALSPS {
		return true
	}
	b := &bits{b: nal.RBSP}
	b.read(4) // video parameter set
	subLayers := int(b.read(3))
	b.read(1)  // temporal id nesting
	b.skip(96) // general profile, tier and level
	var profile, level [8]bool
	for i := range subLayers {
		profile[i] = b.read(1) == 1
		level[i] = b.read(1) == 1
	}
	if subLayers > 0 {
		b.skip(2 * (8 - subLayers))
	}
	for i := range subLayers {
		if profile[i] {
			b.skip(88)
		}
		if level[i] {
			b.skip(8)
		}
	}
	b.ue() // sequence parameter set id
	chroma := b.ue()
	if chroma == 3 {
		b.read(1)
	}
	w, h := b.ue(), b.ue()
	if b.read(1) == 1 { // conformance window
		b.ue()
		b.ue()
		b.ue()
		b.ue()
	}
	luma, colour := b.ue(), b.ue()
	if b.bad || w == 0 || h == 0 || w > 1<<20 || h > 1<<20 {
		return false
	}
	s.pixels = max(s.pixels, int(w*h))
	s.kind.highDepth = s.kind.highDepth || luma > 0 || colour > 0
	s.kind.fullColour = s.kind.fullColour || chroma >= 2
	return true
}

// bits reads a bit stream, most significant bit first, remembering that a
// read ran past the end.
type bits struct {
	b   []byte
	pos int
	bad bool
}

func (b *bits) read(n int) uint64 {
	var v uint64
	for range n {
		if b.pos >= len(b.b)*8 {
			b.bad = true
			return 0
		}
		v = v<<1 | uint64(b.b[b.pos/8]>>(7-b.pos%8)&1)
		b.pos++
	}
	return v
}

func (b *bits) skip(n int) {
	b.pos += n
	if b.pos > len(b.b)*8 {
		b.bad = true
	}
}

// ue reads an unsigned Exp-Golomb code.
func (b *bits) ue() uint64 {
	zeros := 0
	for b.read(1) == 0 {
		if b.bad || zeros >= 32 {
			b.bad = true
			return 0
		}
		zeros++
	}
	return 1<<zeros - 1 + b.read(zeros)
}
