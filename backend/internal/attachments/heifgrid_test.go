package attachments

import (
	"bytes"
	"testing"

	"github.com/gen2brain/h265/heic"
)

// Issue #363: what a grid can ask for is bounded by its own output size, not
// by the size its ispe box claims, and by what its tiles are coded at, not by
// what is left of them once cropped: each is decoded whole, under the lock
// every photo waits for.

// gridFile is a file of one grid of rows x cols times the same tile onto a
// w x h output, whose ispe claims claimW x claimH.
func gridFile(brand, itemType string, config, data []byte, rows, cols, w, h, claimW, claimH int) []byte {
	tiles := make([]int, rows*cols)
	for i := range tiles {
		tiles[i] = 2
	}
	return buildTestHEIF(brand, 1,
		[]testItem{
			{"grid", testGrid(rows, cols, w, h), []byte{2}},
			{itemType, data, []byte{0x81}},
		},
		[][]byte{config, testIspe(claimW, claimH)},
		[]testRef{{"dimg", 1, tiles}},
		len(data)*rows*cols)
}

func TestCheckHEIC_GridBounds(t *testing.T) {
	small, smallData := testPicture(t, "x265-quad.heic", "hvcC")
	large, largeData := testPicture(t, "tenbit-12mp.heic", "hvcC")

	// The tiles phones write, 512x512.
	var buf bytes.Buffer
	if err := heic.Encode(&buf, heicMemoryGradient(512, 512), heic.EncodeOptions{Chroma: heic.Chroma420, Quality: 30}); err != nil {
		t.Fatalf("encode the tile: %v", err)
	}
	phone, phoneData := pictureOf(t, buf.Bytes(), "hvcC")

	for _, tc := range []struct {
		name string
		file []byte
		ok   bool
	}{
		{"a 12 MP phone grid", gridFile("heic", "hvc1", phone, phoneData, 6, 8, 4032, 3024, 4032, 3024), true},
		{"a 48 MP phone grid", gridFile("heic", "hvc1", phone, phoneData, 12, 16, 8064, 6048, 8064, 6048), true},
		{"a small grid of phone tiles", gridFile("heic", "hvc1", phone, phoneData, 2, 2, 600, 600, 600, 600), true},
		{"many tiles behind a size claimed large", gridFile("heic", "hvc1", small, smallData, 27, 27, 216, 216, 7000, 7000), false},
		{"large tiles cropped to almost nothing", gridFile("heic", "hvc1", large, largeData, 4, 4, 8, 8, 8, 8), false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, err := checkHEIC(tc.file)
			if tc.ok && err != nil {
				t.Errorf("err = %v, want it accepted", err)
			} else if !tc.ok {
				wantUnreadable(t, err)
			}
		})
	}
}

func TestCheckAVIF_GridBounds(t *testing.T) {
	config, data := testPicture(t, "av-tenbit-12mp.avif", "av1C")
	_, _, err := checkAVIF(gridFile("avif", "av01", config, data, 4, 4, 8, 8, 8, 8))
	wantUnreadable(t, err)
}

// An AV1 frame may be larger than its sequence header allows, so the tiles
// are bounded again once the first is decoded. A grid of one column bounds
// their width by nothing else.
func TestAVIFDecode_GridTilesBounded(t *testing.T) {
	config, data := testPicture(t, "av-tenbit-12mp.avif", "av1C")
	f, ok := parseHEIF(gridFile("avif", "av01", config, data, 2, 1, 8, 8, 8, 8))
	if !ok {
		t.Fatal("parse")
	}
	d := avifPicture{f: f, limit: maxPhotoPixels}
	first, ok := d.frame(2)
	if !ok {
		t.Fatal("the tile is not decoded")
	}
	g := heifGrid{rows: 2, cols: 1, w: 8, h: first.Height + 1, tiles: []uint32{2, 2}}
	if _, _, ok := d.grid(g, false); ok {
		t.Error("two 12 MP tiles were decoded for an 8 pixel wide grid")
	}
}
