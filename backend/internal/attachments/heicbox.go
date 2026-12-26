package attachments

import "encoding/binary"

// Issue #363, slice 3: the geometry boxes of a HEIF file — clap, irot,
// imir — are the authority for how the picture is turned and cropped, and
// the decoder library leaves applying them to the caller (it applies only
// a clean aperture that falls on the chroma grid, and never irot or imir
// without its AutoRotate option, which forces an RGBA copy). This parser
// reads the primary item's properties out of the meta box, the same layout
// the library reads.

// heifGeometry is the geometry the primary item of a HEIF file declares.
// A nil field is a box the file does not carry.
type heifGeometry struct {
	clap *[8]uint32
	irot *int // quarter-turns anti-clockwise, 0 to 3
	imir *int // axis: 0 top-bottom, 1 left-right
}

// parseHEIFGeometry answers the clap, irot and imir boxes associated with
// the primary item of the HEIF file in data. A file too malformed to walk
// answers no geometry — the decode itself will refuse it.
func parseHEIFGeometry(data []byte) heifGeometry {
	var geo heifGeometry
	var primary uint32
	var havePrimary bool
	var props []heifProperty
	assocs := map[uint32][]int{}

	walkHEIFBoxes(data, func(typ string, payload []byte) {
		if typ != "meta" || len(payload) < 4 {
			return
		}
		walkHEIFBoxes(payload[4:], func(typ string, payload []byte) {
			switch typ {
			case "pitm":
				if len(payload) < 6 {
					return
				}
				if payload[0] == 0 {
					primary = uint32(binary.BigEndian.Uint16(payload[4:6]))
				} else if len(payload) >= 8 {
					primary = binary.BigEndian.Uint32(payload[4:8])
				} else {
					return
				}
				havePrimary = true
			case "iprp":
				walkHEIFBoxes(payload, func(typ string, payload []byte) {
					switch typ {
					case "ipco":
						walkHEIFBoxes(payload, func(typ string, payload []byte) {
							props = append(props, heifProperty{typ, payload})
						})
					case "ipma":
						parseHEIFIpma(payload, assocs)
					}
				})
			}
		})
	})

	if !havePrimary {
		return geo
	}
	for _, idx := range assocs[primary] {
		if idx < 0 || idx >= len(props) {
			continue
		}
		p := props[idx]
		switch p.typ {
		case "irot":
			if geo.irot == nil && len(p.payload) >= 1 {
				a := int(p.payload[0] & 3)
				geo.irot = &a
			}
		case "imir":
			if geo.imir == nil && len(p.payload) >= 1 {
				a := int(p.payload[0] & 1)
				geo.imir = &a
			}
		case "clap":
			if geo.clap == nil && len(p.payload) >= 32 {
				var c [8]uint32
				for i := range c {
					c[i] = binary.BigEndian.Uint32(p.payload[4*i : 4*i+4])
				}
				geo.clap = &c
			}
		}
	}
	return geo
}

// heifProperty is one entry of the ipco property container.
type heifProperty struct {
	typ     string
	payload []byte
}

// walkHEIFBoxes calls fn for each box in b, stopping at the first malformed
// one. Boxes with a 64-bit large size and boxes running to the end of their
// parent are understood.
func walkHEIFBoxes(b []byte, fn func(typ string, payload []byte)) {
	for i := 0; i+8 <= len(b); {
		size := uint64(binary.BigEndian.Uint32(b[i : i+4]))
		typ := string(b[i+4 : i+8])
		hdr := 8
		switch size {
		case 1:
			if i+16 > len(b) {
				return
			}
			size = binary.BigEndian.Uint64(b[i+8 : i+16])
			hdr = 16
		case 0:
			size = uint64(len(b) - i)
		}
		if size < uint64(hdr) || size > uint64(len(b)-i) {
			return
		}
		fn(typ, b[i+hdr:i+int(size)])
		i += int(size)
	}
}

// parseHEIFIpma records, per item id, the property indices (0-based into
// ipco) the ipma box associates with it.
func parseHEIFIpma(payload []byte, assocs map[uint32][]int) {
	if len(payload) < 8 {
		return
	}
	version := payload[0]
	flags := uint32(payload[1])<<16 | uint32(payload[2])<<8 | uint32(payload[3])
	count := int(binary.BigEndian.Uint32(payload[4:8]))
	off := 8
	for e := 0; e < count; e++ {
		var item uint32
		if version == 0 {
			if off+2 > len(payload) {
				return
			}
			item = uint32(binary.BigEndian.Uint16(payload[off : off+2]))
			off += 2
		} else {
			if off+4 > len(payload) {
				return
			}
			item = binary.BigEndian.Uint32(payload[off : off+4])
			off += 4
		}
		if off+1 > len(payload) {
			return
		}
		n := int(payload[off])
		off++
		for k := 0; k < n; k++ {
			var idx int
			if flags&1 != 0 {
				if off+2 > len(payload) {
					return
				}
				idx = int(binary.BigEndian.Uint16(payload[off:off+2]) & 0x7fff)
				off += 2
			} else {
				if off+1 > len(payload) {
					return
				}
				idx = int(payload[off] & 0x7f)
				off++
			}
			if idx > 0 {
				assocs[item] = append(assocs[item], idx-1)
			}
		}
	}
}
