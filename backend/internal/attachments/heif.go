package attachments

import (
	"encoding/binary"
	"slices"
)

// Issue #363 (ADR 0016): the container HEIC and AVIF share. The meta box of
// a photo is read here before anything is decoded: to bound what a small
// file can ask for, to read the geometry, and — for AVIF — to feed the
// decoder. It reads the boxes the way the decoding libraries do (the first
// meta box, uuid boxes skipped, the entries of repeated boxes appended), so
// that what is checked is what gets decoded, and a file it cannot walk is
// refused.

// maxDecodedBytesFactor bounds the coded data a conversion reads, grid tiles
// and alpha pictures counted each time they are used, as a multiple of the
// file's size: items cannot name the same bytes over and over.
const maxDecodedBytesFactor = 2

const (
	// maxGridTiles bounds the tiles of a grid whatever its output size:
	// each tile is decoded separately, with its own setup, so their count
	// is bounded even behind a small picture.
	maxGridTiles = 64
	// gridTilePixels is the stitched output area one further tile may
	// cover beyond maxGridTiles: a large picture may carry one tile per
	// this many pixels of its output, which keeps the per-tile setup a
	// small fraction of the work the output itself is.
	gridTilePixels = 256 * 256
	// gridWorkFactor bounds the pixels the tiles of a grid are coded at,
	// all together, as a multiple of its output: each is decoded whole,
	// however little of it is kept. Tiles that just cover a picture, the
	// last row and column overlapping it, stay under four times its size.
	gridWorkFactor = 4
	// gridWorkFloor is the output below which a grid is bounded as if it
	// had this many pixels.
	gridWorkFloor = 1 << 20
)

// The names of an alpha auxiliary picture.
const (
	alphaURNMPEGB = "urn:mpeg:mpegB:cicp:systems:auxiliary:alpha"
	alphaURNHEVC  = "urn:mpeg:hevc:2015:auxid:1"
)

type heifFile struct {
	data    []byte
	primary uint32
	items   map[uint32]*heifItem
	order   []uint32
	props   []heifProperty
	refs    []heifRef
	idat    []byte
}

type heifItem struct {
	typ     string
	method  uint8
	base    uint64
	extents []heifExtent
	props   []int // 0-based indices into props, in association order
	// essential holds the indices of the associations marked essential:
	// a reader that does not know such a property must leave the item.
	essential []int
}

type heifExtent struct{ off, len uint64 }

type heifRef struct {
	typ  string
	from uint32
	to   []uint32
}

// heifProperty is one entry of the ipco property container.
type heifProperty struct {
	typ     string
	payload []byte
}

// walkHEIFBoxes calls fn for each box in b, uuid boxes left out, and reports
// whether every box was well formed. Boxes with a 64-bit large size and boxes
// running to the end of their parent are understood.
func walkHEIFBoxes(b []byte, fn func(typ string, payload []byte)) bool {
	for i := 0; i+8 <= len(b); {
		size := uint64(binary.BigEndian.Uint32(b[i : i+4]))
		typ := string(b[i+4 : i+8])
		hdr := 8
		switch size {
		case 1:
			if i+16 > len(b) {
				return false
			}
			size = binary.BigEndian.Uint64(b[i+8 : i+16])
			hdr = 16
		case 0:
			size = uint64(len(b) - i)
		}
		if size < uint64(hdr) || size > uint64(len(b)-i) {
			return false
		}
		if typ != "uuid" {
			fn(typ, b[i+hdr:i+int(size)])
		}
		i += int(size)
	}
	return true
}

// hideMovie renames the top-level moov boxes of data to free boxes, in place.
// A photo is its picture items: the video part of a Live Photo or a motion
// photo is left alone, and the decoder's image sequence path, which decodes
// on goroutines of its own, is never reached.
func hideMovie(data []byte) {
	walkHEIFBoxes(data, func(typ string, payload []byte) {
		if typ != "moov" {
			return
		}
		// The type sits before the payload, after the size field: at -4,
		// or -12 behind a 64-bit size.
		start := cap(data) - cap(payload)
		for _, at := range []int{start - 4, start - 12} {
			if at >= 4 && string(data[at:at+4]) == "moov" {
				copy(data[at:at+4], "free")
				return
			}
		}
	})
}

// cursor reads big-endian fields, remembering that one ran past the end.
type cursor struct {
	b   []byte
	bad bool
}

func (c *cursor) uint(n int) uint64 {
	if n > len(c.b) {
		c.bad, c.b = true, nil
		return 0
	}
	var v uint64
	for _, x := range c.b[:n] {
		v = v<<8 | uint64(x)
	}
	c.b = c.b[n:]
	return v
}

func (c *cursor) str(n int) string {
	if n > len(c.b) {
		c.bad, c.b = true, nil
		return ""
	}
	s := string(c.b[:n])
	c.b = c.b[n:]
	return s
}

// parseHEIF reads the meta box of the HEIF file in data. ok is false when the
// file has none, or one that cannot be walked.
func parseHEIF(data []byte) (f *heifFile, ok bool) {
	f = &heifFile{data: data, items: map[uint32]*heifItem{}}
	ok = true
	seen := false
	if !walkHEIFBoxes(data, func(typ string, payload []byte) {
		if typ != "meta" || seen {
			return
		}
		seen = true
		ok = len(payload) >= 4 && f.parseMeta(payload[4:])
	}) {
		return nil, false
	}
	return f, ok && seen
}

func (f *heifFile) item(id uint32) *heifItem {
	it := f.items[id]
	if it == nil {
		it = &heifItem{}
		f.items[id] = it
		f.order = append(f.order, id)
	}
	return it
}

func (f *heifFile) parseMeta(b []byte) bool {
	ok := true
	walked := walkHEIFBoxes(b, func(typ string, p []byte) {
		c := &cursor{b: p}
		switch typ {
		case "pitm":
			version := c.uint(4) >> 24
			if version == 0 {
				f.primary = uint32(c.uint(2))
			} else {
				f.primary = uint32(c.uint(4))
			}
		case "iloc":
			f.parseIloc(c)
		case "iinf":
			f.parseIinf(c)
		case "iref":
			f.parseIref(c)
		case "idat":
			f.idat = p
		case "iprp":
			if !walkHEIFBoxes(p, func(typ string, p []byte) {
				switch typ {
				case "ipco":
					if !walkHEIFBoxes(p, func(typ string, p []byte) {
						f.props = append(f.props, heifProperty{typ, p})
					}) {
						ok = false
					}
				case "ipma":
					c := &cursor{b: p}
					f.parseIpma(c)
					ok = ok && !c.bad
				}
			}) {
				ok = false
			}
		}
		ok = ok && !c.bad
	})
	return ok && walked
}

func (f *heifFile) parseIloc(c *cursor) {
	version := c.uint(4) >> 24
	sizes := c.uint(1)
	offSize, lenSize := int(sizes>>4), int(sizes&0xf)
	sizes = c.uint(1)
	baseSize, idxSize := int(sizes>>4), int(sizes&0xf)
	if version < 1 {
		idxSize = 0
	}
	for _, n := range []int{offSize, lenSize, baseSize, idxSize} {
		if n != 0 && n != 4 && n != 8 {
			c.bad = true
			return
		}
	}
	countSize, idSize := 2, 2
	if version >= 2 {
		idSize = 4
	}
	if version == 2 {
		countSize = 4
	}
	for n := c.uint(countSize); n > 0 && !c.bad; n-- {
		it := f.item(uint32(c.uint(idSize)))
		if version >= 1 {
			it.method = uint8(c.uint(2) & 0xf)
		}
		c.uint(2) // data reference
		it.base = c.uint(baseSize)
		for e := c.uint(2); e > 0 && !c.bad; e-- {
			c.uint(idxSize)
			off := c.uint(offSize)
			l := c.uint(lenSize)
			it.extents = append(it.extents, heifExtent{off, l})
		}
	}
}

func (f *heifFile) parseIinf(c *cursor) {
	if c.uint(4)>>24 == 0 {
		c.uint(2)
	} else {
		c.uint(4)
	}
	if c.bad {
		return
	}
	if !walkHEIFBoxes(c.b, func(typ string, p []byte) {
		if typ != "infe" {
			return
		}
		e := &cursor{b: p}
		version := e.uint(4) >> 24
		if version < 2 {
			return
		}
		idSize := 2
		if version > 2 {
			idSize = 4
		}
		id := uint32(e.uint(idSize))
		e.uint(2) // protection index
		itemType := e.str(4)
		if e.bad {
			c.bad = true
			return
		}
		f.item(id).typ = itemType
	}) {
		c.bad = true
	}
}

func (f *heifFile) parseIref(c *cursor) {
	idSize := 4
	if c.uint(4)>>24 == 0 {
		idSize = 2
	}
	if c.bad {
		return
	}
	if !walkHEIFBoxes(c.b, func(typ string, p []byte) {
		r := &cursor{b: p}
		ref := heifRef{typ: typ, from: uint32(r.uint(idSize))}
		for n := r.uint(2); n > 0 && !r.bad; n-- {
			ref.to = append(ref.to, uint32(r.uint(idSize)))
		}
		if r.bad {
			c.bad = true
			return
		}
		f.refs = append(f.refs, ref)
	}) {
		c.bad = true
	}
}

func (f *heifFile) parseIpma(c *cursor) {
	head := c.uint(4)
	version, large := head>>24, head&1 != 0
	idSize := 2
	if version >= 1 {
		idSize = 4
	}
	for n := c.uint(4); n > 0 && !c.bad; n-- {
		id := uint32(c.uint(idSize))
		count := c.uint(1)
		for ; count > 0 && !c.bad; count-- {
			size, mark := 1, uint64(0x80)
			if large {
				size, mark = 2, 0x8000
			}
			v := c.uint(size)
			idx := int(v &^ mark)
			if idx > 0 && !c.bad {
				it := f.item(id)
				it.props = append(it.props, idx-1)
				if v&mark != 0 {
					it.essential = append(it.essential, idx-1)
				}
			}
		}
	}
}

// prop answers the payload of the first property of the given type associated
// with the item.
func (f *heifFile) prop(id uint32, typ string) ([]byte, bool) {
	it := f.items[id]
	if it == nil {
		return nil, false
	}
	for _, idx := range it.props {
		if idx < len(f.props) && f.props[idx].typ == typ {
			return f.props[idx].payload, true
		}
	}
	return nil, false
}

// spans answers where an item's extents lie, in the file or in the idat box,
// and their total length, which cannot exceed the file's size.
func (f *heifFile) spans(id uint32) (src []byte, spans []heifExtent, total uint64, ok bool) {
	it := f.items[id]
	if it == nil || it.method > 1 {
		return nil, nil, 0, false
	}
	src = f.data
	if it.method == 1 {
		src = f.idat
	}
	size := uint64(len(src))
	for _, e := range it.extents {
		off := it.base + e.off
		if off < it.base || off > size {
			return nil, nil, 0, false
		}
		n := e.len
		if n == 0 {
			n = size - off
		}
		if n > size-off {
			return nil, nil, 0, false
		}
		total += n
		if total > uint64(len(f.data)) {
			return nil, nil, 0, false
		}
		spans = append(spans, heifExtent{off, n})
	}
	return src, spans, total, len(spans) > 0
}

// itemData answers an item's data, its extents put end to end.
func (f *heifFile) itemData(id uint32) ([]byte, bool) {
	src, spans, total, ok := f.spans(id)
	if !ok {
		return nil, false
	}
	if len(spans) == 1 {
		return src[spans[0].off : spans[0].off+total], true
	}
	out := make([]byte, 0, total)
	for _, e := range spans {
		out = append(out, src[e.off:e.off+e.len]...)
	}
	return out, true
}

// refsFrom answers the targets of the references of a type from an item.
func (f *heifFile) refsFrom(typ string, from uint32) []uint32 {
	var out []uint32
	for _, r := range f.refs {
		if r.typ == typ && r.from == from {
			out = append(out, r.to...)
		}
	}
	return out
}

// hasUnknownEssential reports whether the item has an essential association
// to a property that is not one of known, or to none at all.
func (f *heifFile) hasUnknownEssential(id uint32, known map[string]bool) bool {
	it := f.items[id]
	if it == nil {
		return false
	}
	return slices.ContainsFunc(it.essential, func(idx int) bool {
		return idx >= len(f.props) || !known[f.props[idx].typ]
	})
}

// alphaOf answers the auxiliary item carrying the alpha of an item.
func (f *heifFile) alphaOf(id uint32) (uint32, bool) {
	if all := f.alphasOf(id); len(all) > 0 {
		return all[0], true
	}
	return 0, false
}

// alphasOf answers every auxiliary item that names itself the alpha of an
// item. A picture has one at most: with more, which one is decoded depends on
// the reader, and the check refuses the file.
func (f *heifFile) alphasOf(id uint32) []uint32 {
	var out []uint32
	for _, r := range f.refs {
		if r.typ != "auxl" || len(r.to) == 0 || r.to[0] != id {
			continue
		}
		p, ok := f.prop(r.from, "auxC")
		if !ok || len(p) < 4 {
			continue
		}
		urn, _, _ := cutNUL(p[4:])
		if (urn == alphaURNMPEGB || urn == alphaURNHEVC) && !slices.Contains(out, r.from) {
			out = append(out, r.from)
		}
	}
	return out
}

func cutNUL(b []byte) (string, []byte, bool) {
	i := slices.Index(b, 0)
	if i < 0 {
		return string(b), nil, false
	}
	return string(b[:i]), b[i+1:], true
}

// heifGrid is a grid item: rows x cols tiles stitched into a w x h picture.
type heifGrid struct {
	rows, cols int
	w, h       int
	tiles      []uint32
}

// grid reads a grid item's descriptor and its tiles.
func (f *heifFile) grid(id uint32) (heifGrid, bool) {
	data, ok := f.itemData(id)
	if !ok {
		return heifGrid{}, false
	}
	c := &cursor{b: data}
	c.uint(1)
	flags := c.uint(1)
	g := heifGrid{rows: int(c.uint(1)) + 1, cols: int(c.uint(1)) + 1}
	n := 2
	if flags&1 != 0 {
		n = 4
	}
	g.w, g.h = int(c.uint(n)), int(c.uint(n))
	g.tiles = f.refsFrom("dimg", id)
	return g, !c.bad && g.w > 0 && g.h > 0 && len(g.tiles) == g.rows*g.cols
}

// ispe answers the declared size of an item.
func (f *heifFile) ispe(id uint32) (w, h uint64, ok bool) {
	p, ok := f.prop(id, "ispe")
	if !ok || len(p) < 12 {
		return 0, 0, false
	}
	return uint64(binary.BigEndian.Uint32(p[4:8])), uint64(binary.BigEndian.Uint32(p[8:12])), true
}

// overDeclared reports whether any picture the file declares is over limit
// pixels: every ispe property, and the output of every grid.
func (f *heifFile) overDeclared(limit int) bool {
	for _, p := range f.props {
		if p.typ == "ispe" && len(p.payload) >= 12 {
			w := uint64(binary.BigEndian.Uint32(p.payload[4:8]))
			h := uint64(binary.BigEndian.Uint32(p.payload[8:12]))
			if h != 0 && w > uint64(limit)/h {
				return true
			}
		}
	}
	for _, id := range f.order {
		if f.items[id].typ != "grid" {
			continue
		}
		if g, ok := f.grid(id); ok && uint64(g.w) > uint64(limit)/uint64(g.h) {
			return true
		}
	}
	return false
}

// codedItem is one coded picture a decode reads.
type codedItem struct {
	id    uint32
	alpha bool
}

// tileRun is one set of tiles a decode stitches: the items of from to to,
// excluded, onto output pixels.
type tileRun struct {
	from, to int
	output   uint64
}

// gridWorkExceeds reports whether decoding this many tiles of this coded size
// is out of proportion to the picture they make.
func gridWorkExceeds(tiles, tilePixels, output uint64) bool {
	return tiles*tilePixels > gridWorkFactor*max(output, gridWorkFloor)
}

// overWorked reports whether a run of tiles is coded at far more than it
// shows, pixels being the coded size of each item. The largest of a run
// counts for all of it: a tile may be decoded with the parameters of another.
func overWorked(items []codedItem, runs []tileRun, pixels map[uint32]uint64) bool {
	return slices.ContainsFunc(runs, func(r tileRun) bool {
		var largest uint64
		for _, it := range items[r.from:r.to] {
			largest = max(largest, pixels[it.id])
		}
		return gridWorkExceeds(uint64(r.to-r.from), largest, r.output)
	})
}

// decodedItems answers the coded items a decode of the primary picture reads —
// the picture or its grid tiles, then their alpha — each of one of the codec's
// item types, and the runs of them that are tiles. ok is false when the pictures cannot be made out, a picture has
// more than one alpha, a grid has more tiles than its size accounts for, or
// the data read adds up to far more than the file. known, when not nil, is
// the properties the decoder implements: it would leave an item with another
// marked essential, and read something else than what is checked here.
func (f *heifFile) decodedItems(known map[string]bool, codecTypes ...string) (items []codedItem, runs []tileRun, ok bool) {
	var work uint64
	refused := func(id uint32) bool {
		return known != nil && f.hasUnknownEssential(id, known)
	}
	// add takes one picture item, grid or coded, and everything it reads.
	// The alpha of a grid's tile is decoded as a coded picture, never as a
	// grid of its own.
	add := func(id uint32, alpha, mayBeGrid bool) bool {
		it := f.items[id]
		if it == nil || refused(id) {
			return false
		}
		tiles := []uint32{id}
		var output uint64
		if it.typ == "grid" {
			g, ok := f.grid(id)
			if !ok || !mayBeGrid {
				return false
			}
			// The grid's own size is what is stitched, whatever its ispe
			// box claims.
			output = uint64(g.w) * uint64(g.h)
			if uint64(len(g.tiles)) > max(maxGridTiles, output/gridTilePixels) {
				return false
			}
			tiles = g.tiles
		}
		for _, t := range tiles {
			it := f.items[t]
			if it == nil || !slices.Contains(codecTypes, it.typ) || refused(t) {
				return false
			}
			_, _, n, ok := f.spans(t)
			if !ok {
				return false
			}
			work += n
			if work > maxDecodedBytesFactor*uint64(len(f.data)) {
				return false
			}
			items = append(items, codedItem{t, alpha})
		}
		if it.typ == "grid" {
			runs = append(runs, tileRun{len(items) - len(tiles), len(items), output})
		}
		return true
	}

	primary := f.items[f.primary]
	if primary == nil || !add(f.primary, false, true) {
		return nil, nil, false
	}
	if a := f.alphasOf(f.primary); len(a) > 0 {
		if len(a) > 1 || !add(a[0], true, true) {
			return nil, nil, false
		}
	} else if primary.typ == "grid" {
		// Else the alpha may sit on the tiles, each its own.
		from := len(items)
		for _, t := range f.refsFrom("dimg", f.primary) {
			a := f.alphasOf(t)
			if len(a) > 1 || len(a) == 1 && !add(a[0], true, false) {
				return nil, nil, false
			}
		}
		// The alpha tiles are stitched onto the primary picture's size.
		if len(items) > from {
			runs = append(runs, tileRun{from, len(items), runs[0].output})
		}
	}
	return items, runs, true
}

// geometry answers the clap, irot and imir boxes of the primary item.
func (f *heifFile) geometry() heifGeometry {
	var geo heifGeometry
	if p, ok := f.prop(f.primary, "irot"); ok && len(p) >= 1 {
		a := int(p[0] & 3)
		geo.irot = &a
	}
	if p, ok := f.prop(f.primary, "imir"); ok && len(p) >= 1 {
		a := int(p[0] & 1)
		geo.imir = &a
	}
	if p, ok := f.prop(f.primary, "clap"); ok && len(p) >= 32 {
		var c [8]uint32
		for i := range c {
			c[i] = binary.BigEndian.Uint32(p[4*i : 4*i+4])
		}
		geo.clap = &c
	}
	return geo
}

// exif answers the TIFF payload of the file's Exif item, or nil: the item
// starts with the offset of the TIFF header in what follows.
func (f *heifFile) exif() []byte {
	for _, id := range f.order {
		if f.items[id].typ != "Exif" {
			continue
		}
		data, ok := f.itemData(id)
		if !ok || len(data) < 4 {
			return nil
		}
		off := uint64(binary.BigEndian.Uint32(data))
		if off > uint64(len(data)-4) {
			return nil
		}
		return data[4+off:]
	}
	return nil
}
