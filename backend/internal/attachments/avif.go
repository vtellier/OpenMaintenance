package attachments

import (
	"encoding/binary"
	"image"
	"log"
	"runtime"
	"runtime/debug"

	"github.com/gen2brain/gav1d/av1"
)

// Issue #363 (doc/file-storage.md, "HEIC and AVIF photos"; ADR 0016): an
// AVIF photo is converted to JPEG under the same rules as a HEIC one.
// github.com/gen2brain/gav1d's avif package decodes on goroutines of its own,
// where a panic would stop the server and cannot be asked not to, so only its
// AV1 decoder is used, on one thread; the container is read here (heif.go).

// convertAVIF decodes the AV1-coded HEIF in data — its main picture only —
// and answers the JPEG to store for it and the original name to keep, its
// extension changed to .jpg, as convertHEIC does for a HEIC.
func convertAVIF(data []byte, originalName string) (out []byte, name string, err error) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("convert AVIF: decoder panic: %v", r)
			out, name, err = nil, "", refusal{ErrUnreadable, photoUnreadableReason}
		}
	}()

	copyMu.Lock()
	defer copyMu.Unlock()
	defer debug.FreeOSMemory()

	// The limits are read from the headers before anything is decoded.
	f, limit, err := checkAVIF(data)
	if err != nil {
		return nil, "", err
	}
	return convertAVIFAtLimit(f, originalName, limit)
}

// convertAVIFAtLimit is convertAVIF once the file is checked: the decode,
// held to the pixel limit as a backstop, then the conversion.
func convertAVIFAtLimit(f *heifFile, originalName string, limit int) ([]byte, string, error) {
	img, colour, ok := avifPicture{f: f, limit: limit}.primary()
	if !ok {
		return nil, "", refusal{ErrUnreadable, photoUnreadableReason}
	}
	runtime.GC() // the decoder's pictures
	return encodeConverted(img, colour, f.geometry(), f.exif(), originalName)
}

// av1Stream is what the sequence headers of one file declare.
type av1Stream struct {
	kind   pictureKind
	pixels int // of the largest frame any sequence header allows
}

// checkAVIF answers the parsed file and the frame size the decoder is to be
// held to, or the refusal of the AVIF.
func checkAVIF(data []byte) (*heifFile, int, error) {
	unreadable := refusal{ErrUnreadable, photoUnreadableReason}

	f, ok := parseHEIF(data)
	if !ok {
		return nil, 0, unreadable
	}
	if f.overDeclared(maxPhotoPixels) {
		return nil, 0, refusal{ErrTooLarge, photoPixelsReason(maxPhotoPixels)}
	}
	items, runs, ok := f.decodedItems(nil, "av01")
	if !ok {
		return nil, 0, unreadable
	}

	var s av1Stream
	sizes := map[uint32]uint64{}
	seen := map[codedItem]bool{}
	for _, it := range items {
		if seen[it] {
			continue
		}
		seen[it] = true
		s.kind.alpha = s.kind.alpha || it.alpha
		largest := s.pixels
		s.pixels = 0
		if !s.item(f, it.id) {
			return nil, 0, unreadable
		}
		sizes[it.id] = uint64(s.pixels)
		s.pixels = max(s.pixels, largest)
	}

	limit := s.kind.avifLimit()
	coded := limit + limit/codedPadding
	if f.overDeclared(limit) || s.pixels > coded {
		return nil, 0, refusal{ErrTooLarge, photoPixelsReason(limit)}
	}
	if overWorked(items, runs, sizes) {
		return nil, 0, unreadable
	}
	return f, coded, nil
}

// The OBU types a still picture is made of that are counted here.
const (
	obuSequenceHeader       = 1
	obuFrameHeader          = 3
	obuFrame                = 6
	obuRedundantFrameHeader = 7
)

// item checks one coded item: it holds one frame, each of which would
// otherwise be kept in memory, and what its sequence headers allow is taken
// in.
func (s *av1Stream) item(f *heifFile, id uint32) bool {
	data, ok := f.itemData(id)
	if !ok {
		return false
	}
	frames, headers := 0, 0
	for len(data) > 0 {
		head := data[0]
		typ, extended, sized := int(head>>3&0xf), head&0x04 != 0, head&0x02 != 0
		data = data[1:]
		if extended {
			if len(data) < 1 {
				return false
			}
			data = data[1:]
		}
		size := uint64(len(data))
		if sized {
			v, n := binary.Uvarint(data) // LEB128, as AV1 writes sizes
			if n <= 0 || v > uint64(len(data)-n) {
				return false
			}
			size, data = v, data[n:]
		}
		switch typ {
		case obuSequenceHeader:
			headers++
			if !s.sequenceHeader(data[:size]) {
				return false
			}
		case obuFrameHeader, obuFrame, obuRedundantFrameHeader:
			frames++
		}
		data = data[size:]
	}
	return headers > 0 && frames == 1
}

// sequenceHeader takes in the frame size, depth and colour sampling a
// sequence header declares.
func (s *av1Stream) sequenceHeader(p []byte) bool {
	b := &bits{b: p}
	profile := b.read(3)
	b.read(1) // still picture
	if b.read(1) == 1 {
		b.read(5) // the reduced header of a still picture: the level
	} else {
		modelInfo, delayLength := false, 0
		if b.read(1) == 1 { // timing info
			b.skip(64)
			if b.read(1) == 1 {
				b.ue()
			}
			if b.read(1) == 1 {
				modelInfo = true
				delayLength = int(b.read(5)) + 1
				b.skip(32 + 5 + 5)
			}
		}
		initialDelay := b.read(1) == 1
		for n := b.read(5); ; n-- {
			b.read(12) // operating point
			if b.read(5) > 7 {
				b.read(1) // tier
			}
			if modelInfo && b.read(1) == 1 {
				b.skip(2*delayLength + 1)
			}
			if initialDelay && b.read(1) == 1 {
				b.read(4)
			}
			if n == 0 || b.bad {
				break
			}
		}
	}
	widthBits, heightBits := int(b.read(4))+1, int(b.read(4))+1
	w, h := b.read(widthBits)+1, b.read(heightBits)+1
	reduced := p[0]&0x08 != 0
	if !reduced && b.read(1) == 1 { // frame id numbers
		b.read(4 + 3)
	}
	b.read(3) // superblock size, filter intra, intra edge filter
	if !reduced {
		b.read(4) // inter-intra, masked compound, warped motion, dual filter
		orderHint := b.read(1) == 1
		if orderHint {
			b.read(2)
		}
		screenContent := uint64(2)
		if b.read(1) == 0 {
			screenContent = b.read(1)
		}
		if screenContent > 0 && b.read(1) == 0 {
			b.read(1)
		}
		if orderHint {
			b.read(3)
		}
	}
	// Super-resolution decodes to one picture and upscales into another.
	// No still photo encoder turns it on: a file that does is refused.
	superRes := b.read(1) == 1
	b.read(2) // CDEF, loop restoration

	high := b.read(1) == 1
	twelve := profile == 2 && high && b.read(1) == 1
	mono := profile != 1 && b.read(1) == 1
	primaries, transfer, matrix := uint64(2), uint64(2), uint64(2)
	if b.read(1) == 1 {
		primaries, transfer, matrix = b.read(8), b.read(8), b.read(8)
	}
	full := false
	switch {
	case mono:
	case primaries == 1 && transfer == 13 && matrix == 0:
		full = true // RGB, not subsampled
	default:
		b.read(1) // colour range
		switch {
		case profile == 1:
			full = true
		case profile == 2 && !twelve:
			full = true // 4:2:2
		case profile == 2:
			x := b.read(1) == 1
			full = !x || b.read(1) == 0
		}
	}
	if b.bad || profile > 2 || superRes {
		return false
	}
	s.pixels = max(s.pixels, int(w*h))
	s.kind.highDepth = s.kind.highDepth || high
	s.kind.fullColour = s.kind.fullColour || full
	return true
}

// avifPicture decodes the pictures of a checked file.
type avifPicture struct {
	f     *heifFile
	limit int
}

// planes is a picture reduced to 8 bits per channel.
type planes struct {
	w, h      int
	ratio     image.YCbCrSubsampleRatio
	mono      bool
	y, cb, cr []byte
	ys, cs    int
}

// primary answers the primary picture with its alpha, cropped to the size the
// item declares, and the colour it is in.
func (d avifPicture) primary() (image.Image, colourInfo, bool) {
	none := colourInfo{}
	id := d.f.primary
	p, colour, ok := d.picture(id, false)
	if !ok {
		return nil, none, false
	}
	w, h := p.w, p.h
	if dw, dh, ok := d.f.ispe(id); ok {
		if dw == 0 || dh == 0 || dw > uint64(p.w) || dh > uint64(p.h) {
			return nil, none, false
		}
		w, h = int(dw), int(dh)
	}

	alpha, ok := d.alpha(id)
	if !ok || alpha != nil && (alpha.w < w || alpha.h < h) {
		return nil, none, false
	}

	rect := image.Rect(0, 0, w, h)
	if p.mono && alpha == nil {
		return &image.Gray{Pix: p.y, Stride: p.ys, Rect: rect}, colour, true
	}
	if p.mono {
		// Neutral colour planes, so the grey composes as colour does.
		p.ratio = image.YCbCrSubsampleRatio420
		p.cs = (p.w + 1) / 2
		p.cb = make([]byte, p.cs*((p.h+1)/2))
		for i := range p.cb {
			p.cb[i] = 128
		}
		p.cr = p.cb
	}
	yc := image.YCbCr{Y: p.y, Cb: p.cb, Cr: p.cr, YStride: p.ys, CStride: p.cs, SubsampleRatio: p.ratio, Rect: rect}
	if alpha == nil {
		return &yc, colour, true
	}
	return &image.NYCbCrA{YCbCr: yc, A: alpha.y, AStride: alpha.ys}, colour, true
}

// alpha answers the alpha picture of an item, in full range, or nil when the
// item has none. A grid without one of its own may have one on every tile.
func (d avifPicture) alpha(id uint32) (*planes, bool) {
	var p *planes
	var colour colourInfo
	var ok bool
	if a, has := d.f.alphaOf(id); has {
		p, colour, ok = d.picture(a, true)
	} else if it := d.f.items[id]; it != nil && it.typ == "grid" {
		g, gridOK := d.f.grid(id)
		if !gridOK {
			return nil, false
		}
		for i, tile := range g.tiles {
			a, has := d.f.alphaOf(tile)
			if !has {
				return nil, true
			}
			g.tiles[i] = a
		}
		p, colour, ok = d.grid(g, true)
	} else {
		return nil, true
	}
	if !ok {
		return nil, false
	}
	if !colour.fullRange {
		g := expandGrayRange(&image.Gray{Pix: p.y, Stride: p.ys, Rect: image.Rect(0, 0, p.w, p.h)})
		p.y, p.ys = g.Pix, g.Stride
	}
	return p, true
}

// picture decodes an image item, coded or grid. lumaOnly leaves the colour
// planes out, as an alpha picture has no use for them.
func (d avifPicture) picture(id uint32, lumaOnly bool) (*planes, colourInfo, bool) {
	it := d.f.items[id]
	if it == nil {
		return nil, colourInfo{}, false
	}
	if it.typ == "grid" {
		g, ok := d.f.grid(id)
		if !ok {
			return nil, colourInfo{}, false
		}
		p, colour, ok := d.grid(g, lumaOnly)
		if !ok {
			return nil, colourInfo{}, false
		}
		return p, d.colour(id, colour), true
	}
	pic, ok := d.frame(id)
	if !ok {
		return nil, colourInfo{}, false
	}
	colour := d.colour(id, frameColour(pic))
	p, ok := framePlanes(pic, lumaOnly)
	return p, colour, ok
}

// frame decodes a coded item, on this goroutine only.
func (d avifPicture) frame(id uint32) (*av1.Picture, bool) {
	data, ok := d.f.itemData(id)
	if !ok {
		return nil, false
	}
	// Film grain is left out: it is synthesised into a second picture as
	// large as the first.
	dec := av1.Decoder{Threads: 1, FrameThreads: 1, FrameSizeLimit: d.limit, SkipFilmGrain: true}
	if p, ok := d.f.prop(id, "a1op"); ok && len(p) >= 1 {
		dec.OperatingPoint = int(p[0] & 0x1f)
	}
	pics, err := dec.DecodeOBUs(data)
	if err != nil || len(pics) != 1 {
		return nil, false
	}
	return pics[0], true
}

// grid decodes the tiles of a grid one by one into its output.
func (d avifPicture) grid(g heifGrid, lumaOnly bool) (*planes, colourInfo, bool) {
	var out *planes
	var colour colourInfo
	var tw, th, depth int
	for i, id := range g.tiles {
		pic, ok := d.frame(id)
		if !ok {
			return nil, colour, false
		}
		ratio, mono, ok := frameRatio(pic)
		if !ok {
			return nil, colour, false
		}
		if out == nil {
			tw, th, depth = pic.Width, pic.Height, pic.BitDepth
			if tw*g.cols < g.w || th*g.rows < g.h || (g.cols-1)*tw >= g.w || (g.rows-1)*th >= g.h ||
				g.w > d.limit/g.h ||
				gridWorkExceeds(uint64(len(g.tiles)), uint64(tw)*uint64(th), uint64(g.w)*uint64(g.h)) {
				return nil, colour, false
			}
			out = newPlanes(g.w, g.h, ratio, mono || lumaOnly)
			out.mono = mono
			colour = d.colour(id, frameColour(pic))
		} else if pic.Width != tw || pic.Height != th || pic.BitDepth != depth || mono != out.mono ||
			!mono && !lumaOnly && ratio != out.ratio {
			return nil, colour, false
		}
		out.put(pic, i%g.cols*tw, i/g.cols*th)
		pic.Release()
	}
	return out, colour, out != nil
}

func newPlanes(w, h int, ratio image.YCbCrSubsampleRatio, lumaOnly bool) *planes {
	p := &planes{w: w, h: h, ratio: ratio, y: make([]byte, w*h), ys: w}
	if !lumaOnly {
		cw, ch := chromaDims(ratio, w, h)
		p.cb, p.cr, p.cs = make([]byte, cw*ch), make([]byte, cw*ch), cw
	}
	return p
}

// framePlanes answers a decoded frame as 8-bit planes: its own memory when it
// is 8-bit, a reduced copy when it is deeper.
func framePlanes(pic *av1.Picture, lumaOnly bool) (*planes, bool) {
	ratio, mono, ok := frameRatio(pic)
	if !ok {
		return nil, false
	}
	if pic.BitDepth == 8 && (mono || lumaOnly || pic.Stride[1] == pic.Stride[2]) {
		p := &planes{w: pic.Width, h: pic.Height, ratio: ratio, mono: mono, y: pic.Data[0], ys: pic.Stride[0]}
		if !mono && !lumaOnly {
			p.cb, p.cr, p.cs = pic.Data[1], pic.Data[2], pic.Stride[1]
		}
		return p, true
	}
	p := newPlanes(pic.Width, pic.Height, ratio, mono || lumaOnly)
	p.mono = mono
	p.put(pic, 0, 0)
	pic.Release()
	return p, true
}

// put copies a frame into the planes at (x, y), reduced to 8 bits, leaving
// out what falls outside.
func (p *planes) put(pic *av1.Picture, x, y int) {
	copyPlane(p.y, p.ys, x, y, min(pic.Width, p.w-x), min(pic.Height, p.h-y), pic.Data[0], pic.Stride[0], pic.BitDepth)
	if p.cb == nil {
		return
	}
	sx, sy := chromaShift(p.ratio)
	cw, ch := chromaDims(p.ratio, p.w, p.h)
	tw, th := chromaDims(p.ratio, pic.Width, pic.Height)
	x, y = x/sx, y/sy
	copyPlane(p.cb, p.cs, x, y, min(tw, cw-x), min(th, ch-y), pic.Data[1], pic.Stride[1], pic.BitDepth)
	copyPlane(p.cr, p.cs, x, y, min(tw, cw-x), min(th, ch-y), pic.Data[2], pic.Stride[2], pic.BitDepth)
}

// copyPlane copies a w x h plane to (x, y) of dst. Above 8 bits the source
// samples are native-endian 16-bit, and the stride is in bytes.
func copyPlane(dst []byte, dstride, x, y, w, h int, src []byte, sstride, depth int) {
	if w <= 0 || h <= 0 {
		return
	}
	for row := range h {
		d := dst[(y+row)*dstride+x:][:w]
		s := src[row*sstride:]
		if depth <= 8 {
			copy(d, s[:w])
			continue
		}
		shift := depth - 8
		for i := range d {
			v := (int(binary.NativeEndian.Uint16(s[2*i:])) + 1<<(shift-1)) >> shift
			d[i] = uint8(min(v, 255))
		}
	}
}

// frameRatio answers the colour sampling of a decoded frame.
func frameRatio(pic *av1.Picture) (ratio image.YCbCrSubsampleRatio, mono, ok bool) {
	switch pic.Layout {
	case av1.LayoutI400:
		return image.YCbCrSubsampleRatio420, true, true
	case av1.LayoutI420:
		return image.YCbCrSubsampleRatio420, false, true
	case av1.LayoutI422:
		return image.YCbCrSubsampleRatio422, false, true
	case av1.LayoutI444:
		return image.YCbCrSubsampleRatio444, false, true
	}
	return 0, false, false
}

// frameColour is the colour the sequence header of a frame declares.
func frameColour(pic *av1.Picture) colourInfo {
	return colourInfo{
		primaries: uint16(pic.ColorPrimaries),
		matrix:    uint16(pic.MatrixCoeffs),
		fullRange: pic.FullRange,
	}
}

// colour answers the colour of an item: what its colr boxes declare over what
// the coded pictures do — codes replace them whole, an ICC profile comes on
// top.
func (d avifPicture) colour(id uint32, coded colourInfo) colourInfo {
	it := d.f.items[id]
	if it == nil {
		return coded
	}
	out := coded
	for _, idx := range it.props {
		if idx >= len(d.f.props) || d.f.props[idx].typ != "colr" {
			continue
		}
		p := d.f.props[idx].payload
		if len(p) < 4 {
			continue
		}
		switch string(p[:4]) {
		case "nclx":
			if len(p) >= 11 {
				out.primaries = binary.BigEndian.Uint16(p[4:6])
				out.matrix = binary.BigEndian.Uint16(p[8:10])
				out.fullRange = p[10]&0x80 != 0
			}
		case "prof", "rICC":
			out.icc = p[4:]
		}
	}
	return out
}
