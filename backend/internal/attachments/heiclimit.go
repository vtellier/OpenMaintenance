package attachments

import (
	"encoding/binary"
	"fmt"
)

// Issue #363, slice 3b (doc/file-storage.md, "Validation & limits"; ADR
// 0016): the limits of a HEIC upload are read from its header before
// anything is decoded — the declared size of every image item against the
// pixel limit, the declared bit depth, which lowers that limit for a file
// of more than 8 bits per channel, and the tile count of every grid against
// a bound that scales with its stitched output. The decoder is given the
// same pixel limit as a backstop, so a header this parser reads differently
// than the decoder still cannot allocate past it.

const (
	// maxPhotoPixels is the most pixels a photo may declare, read from the
	// header before decoding: 50 megapixels. Exactly 50 megapixels is
	// inside the limit.
	maxPhotoPixels = 50_000_000
	// maxPhotoPixelsHighDepth is the pixel limit of a file declaring more
	// than 8 bits per channel. The decoder answers those as a 16-bit
	// interleaved picture, eight bytes a pixel, which cannot meet the
	// 300 MB a conversion may add at 50 megapixels; the limit is lowered
	// to what meets it, measured (ADR 0016), and the refusal states this
	// number.
	maxPhotoPixelsHighDepth = 12_000_000
	// maxGridTiles bounds the tiles of a grid whatever its output size:
	// each tile is decoded separately, with its own setup, so their count
	// is bounded even behind a small picture.
	maxGridTiles = 64
	// gridTilePixels is the stitched output area one further tile may
	// cover beyond maxGridTiles: a large picture may carry one tile per
	// this many pixels of its output, which keeps the per-tile setup a
	// small fraction of the work the output itself is.
	gridTilePixels = 256 * 256
)

// photoPixelsReason is the refusal of a photo over the pixel limit. The
// number comes from the limit itself, so the message cannot drift from it.
func photoPixelsReason(limit uint64) string {
	return fmt.Sprintf("the photo has more than %d megapixels", limit/1_000_000)
}

// heifHeader is what the meta box of a HEIF file declares about its image
// items, read before decoding.
type heifHeader struct {
	// ispe holds the declared width and height of each item that carries
	// an ispe property.
	ispe map[uint32][2]uint32
	// pixi holds the declared bits per channel of each item that carries
	// a pixi property.
	pixi map[uint32][]uint8
	// dimg holds the number of dimg references of each item that has any:
	// the tiles of a grid.
	dimg map[uint32]int
}

// parseHEIFHeader reads the declared sizes, bit depths and grid tile counts
// out of the meta box of the HEIF file in data. A file too malformed to walk
// answers what could be read — the decode itself will refuse it.
func parseHEIFHeader(data []byte) heifHeader {
	h := heifHeader{
		ispe: map[uint32][2]uint32{},
		pixi: map[uint32][]uint8{},
		dimg: map[uint32]int{},
	}
	var props []heifProperty
	assocs := map[uint32][]int{}

	walkHEIFBoxes(data, func(typ string, payload []byte) {
		if typ != "meta" || len(payload) < 4 {
			return
		}
		walkHEIFBoxes(payload[4:], func(typ string, payload []byte) {
			switch typ {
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
			case "iref":
				parseHEIFIref(payload, h.dimg)
			}
		})
	})

	for id, idxs := range assocs {
		for _, idx := range idxs {
			if idx < 0 || idx >= len(props) {
				continue
			}
			p := props[idx]
			switch p.typ {
			case "ispe":
				if len(p.payload) >= 12 {
					h.ispe[id] = [2]uint32{
						binary.BigEndian.Uint32(p.payload[4:8]),
						binary.BigEndian.Uint32(p.payload[8:12]),
					}
				}
			case "pixi":
				if len(p.payload) >= 5 {
					n := int(p.payload[4])
					if 5+n > len(p.payload) {
						n = len(p.payload) - 5
					}
					h.pixi[id] = p.payload[5 : 5+n]
				}
			}
		}
	}
	return h
}

// parseHEIFIref records, per item, how many dimg references the iref box
// makes from it — the tiles of a grid. Only the count is read; the
// referenced ids are the decoder's to follow.
func parseHEIFIref(payload []byte, dimg map[uint32]int) {
	if len(payload) < 4 {
		return
	}
	version := payload[0]
	walkHEIFBoxes(payload[4:], func(typ string, p []byte) {
		if typ != "dimg" {
			return
		}
		var from uint32
		var off int
		if version == 0 {
			if len(p) < 4 {
				return
			}
			from = uint32(binary.BigEndian.Uint16(p[0:2]))
			off = 2
		} else {
			if len(p) < 6 {
				return
			}
			from = binary.BigEndian.Uint32(p[0:4])
			off = 4
		}
		dimg[from] += int(binary.BigEndian.Uint16(p[off : off+2]))
	})
}

// heicFrameLimit answers the pixel limit a HEIC upload's header earns before
// decoding — 50 megapixels, lowered to maxPhotoPixelsHighDepth for a file
// declaring more than 8 bits per channel — and the refusal if the header
// breaks a limit: a declared size over the pixel limit, or a grid whose tile
// count is unbounded work. The limit is also what the decoder is held to, so
// the answer is meant to be passed as its FrameSizeLimit.
func heicFrameLimit(data []byte) (int, error) {
	h := parseHEIFHeader(data)

	limit := uint64(maxPhotoPixels)
	for _, bits := range h.pixi {
		for _, b := range bits {
			if b > 8 {
				limit = maxPhotoPixelsHighDepth
			}
		}
	}

	for _, wh := range h.ispe {
		if uint64(wh[0])*uint64(wh[1]) > limit {
			return 0, refusal{ErrTooLarge, photoPixelsReason(limit)}
		}
	}

	for id, n := range h.dimg {
		bound := uint64(maxGridTiles)
		if wh, ok := h.ispe[id]; ok {
			if scaled := uint64(wh[0]) * uint64(wh[1]) / gridTilePixels; scaled > bound {
				bound = scaled
			}
		}
		if uint64(n) > bound {
			return 0, refusal{ErrUnreadable, photoUnreadableReason}
		}
	}

	return int(limit), nil
}
