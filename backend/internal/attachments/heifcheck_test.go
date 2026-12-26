package attachments

import (
	"bytes"
	"encoding/binary"
	"errors"
	"os"
	"testing"

	"github.com/gen2brain/gav1d/av1"
)

// Issue #363: what the check reads of a file must be what the decoder
// decodes. The HEVC decoder skips an item carrying an essential property it
// does not know, and takes the next alpha item: the check would bound one
// picture while another, unbounded, is decoded.

// wantUnreadable fails unless err is the refusal of an unreadable photo.
func wantUnreadable(t *testing.T, err error) {
	t.Helper()
	if !errors.Is(err, ErrUnreadable) {
		t.Errorf("err = %v, want the refusal of an unreadable photo", err)
	}
}

func TestCheckHEIC_WhatTheDecoderWouldSkip(t *testing.T) {
	config, data := testPicture(t, "x265-quad.heic", "hvcC")
	const (
		essential = 0x80
		cfg       = 1
		size      = 2
		alpha     = 3
		unknown   = 4
	)
	props := [][]byte{config, testIspe(64, 48), testAlphaAuxC(), testBox("zzzz")}
	picture := func(assoc ...byte) testItem {
		return testItem{"hvc1", data, append([]byte{essential | cfg, size}, assoc...)}
	}
	check := func(items []testItem, refs []testRef) error {
		_, err := checkHEIC(buildTestHEIF("heic", 1, items, props, refs, len(data)*len(items)))
		return err
	}
	auxl := func(from, to int) testRef { return testRef{"auxl", from, []int{to}} }

	t.Run("one alpha picture is accepted", func(t *testing.T) {
		if err := check([]testItem{picture(), picture(alpha)}, []testRef{auxl(2, 1)}); err != nil {
			t.Errorf("err = %v", err)
		}
	})
	t.Run("an unknown property not essential is accepted", func(t *testing.T) {
		if err := check([]testItem{picture(unknown)}, nil); err != nil {
			t.Errorf("err = %v", err)
		}
	})
	t.Run("an alpha picture the decoder skips", func(t *testing.T) {
		wantUnreadable(t, check([]testItem{picture(), picture(alpha, essential|unknown)}, []testRef{auxl(2, 1)}))
	})
	t.Run("an essential property beyond the list", func(t *testing.T) {
		wantUnreadable(t, check([]testItem{picture(), picture(alpha, essential|9)}, []testRef{auxl(2, 1)}))
	})
	t.Run("a grid tile with an unknown essential property", func(t *testing.T) {
		grid := testItem{"grid", testGrid(1, 1, 64, 48), []byte{size}}
		wantUnreadable(t, check([]testItem{grid, picture(essential | unknown)},
			[]testRef{{"dimg", 1, []int{2}}}))
	})
	t.Run("an alpha grid with an unknown essential property", func(t *testing.T) {
		grid := testItem{"grid", testGrid(1, 1, 64, 48), []byte{size, alpha, essential | unknown}}
		wantUnreadable(t, check([]testItem{picture(), grid, picture()},
			[]testRef{auxl(2, 1), {"dimg", 2, []int{3}}}))
	})
	t.Run("two alpha pictures", func(t *testing.T) {
		wantUnreadable(t, check([]testItem{picture(), picture(alpha), picture(alpha)},
			[]testRef{auxl(2, 1), auxl(3, 1)}))
	})
	t.Run("two alpha pictures on a tile", func(t *testing.T) {
		grid := testItem{"grid", testGrid(1, 1, 64, 48), []byte{size}}
		wantUnreadable(t, check([]testItem{grid, picture(), picture(alpha), picture(alpha)},
			[]testRef{{"dimg", 1, []int{2}}, auxl(3, 2), auxl(4, 2)}))
	})
}

func TestCheckAVIF_AlphaPictures(t *testing.T) {
	config, data := testPicture(t, "av-quad.avif", "av1C")
	const alpha = 3
	props := [][]byte{config, testIspe(64, 48), testAlphaAuxC()}
	picture := func(assoc ...byte) testItem {
		return testItem{"av01", data, append([]byte{0x81, 2}, assoc...)}
	}
	grid := func(assoc ...byte) testItem {
		return testItem{"grid", testGrid(1, 1, 64, 48), append([]byte{2}, assoc...)}
	}
	check := func(items []testItem, refs []testRef) error {
		_, _, err := checkAVIF(buildTestHEIF("avif", 1, items, props, refs, len(data)*len(items)))
		return err
	}
	auxl := func(from, to int) testRef { return testRef{"auxl", from, []int{to}} }

	t.Run("an alpha picture on a tile is accepted", func(t *testing.T) {
		if err := check([]testItem{grid(), picture(), picture(alpha)},
			[]testRef{{"dimg", 1, []int{2}}, auxl(3, 2)}); err != nil {
			t.Errorf("err = %v", err)
		}
	})
	t.Run("two alpha pictures", func(t *testing.T) {
		wantUnreadable(t, check([]testItem{picture(), picture(alpha), picture(alpha)},
			[]testRef{auxl(2, 1), auxl(3, 1)}))
	})
	// The tile's alpha is decoded as a coded picture: a grid there would
	// have its descriptor decoded, which the check never read.
	t.Run("a grid as the alpha of a tile", func(t *testing.T) {
		wantUnreadable(t, check([]testItem{grid(), picture(), grid(alpha), picture()},
			[]testRef{{"dimg", 1, []int{2}}, auxl(3, 2), {"dimg", 3, []int{4}}}))
	})
}

// Film grain is added to a second picture as large as the first, and
// super-resolution decodes to one picture and upscales into another: either
// doubles what a conversion may take.

// av-grain.avif is a 128x128 still encoded by libaom with film grain.
func TestAVIFDecode_FilmGrainLeftOut(t *testing.T) {
	b, err := os.ReadFile("../../tests/testdata/av-grain.avif")
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	f, limit, err := checkAVIF(b)
	if err != nil {
		t.Fatalf("check: %v", err)
	}
	luma := func(skip bool) []byte {
		data, ok := f.itemData(f.primary)
		if !ok {
			t.Fatal("no data")
		}
		dec := av1.Decoder{Threads: 1, FrameThreads: 1, SkipFilmGrain: skip}
		pics, err := dec.DecodeOBUs(data)
		if err != nil || len(pics) != 1 {
			t.Fatalf("decode: %v, %d pictures", err, len(pics))
		}
		return pics[0].Data[0]
	}
	if bytes.Equal(luma(false), luma(true)) {
		t.Fatal("the file carries no film grain")
	}
	pic, ok := avifPicture{f: f, limit: limit}.frame(f.primary)
	if !ok {
		t.Fatal("the picture is not decoded")
	}
	if !bytes.Equal(pic.Data[0], luma(true)) {
		t.Error("the film grain was synthesised, into a second picture")
	}
}

// withSuperRes answers the coded data of a still picture with
// enable_superres set in its reduced sequence header.
func withSuperRes(t *testing.T, data []byte) []byte {
	t.Helper()
	out := append([]byte{}, data...)
	for at := 0; at+2 <= len(out); {
		typ, sized := out[at]>>3&0xf, out[at]&0x02 != 0
		size, n := binary.Uvarint(out[at+1:])
		if !sized || n <= 0 {
			break
		}
		start := at + 1 + n
		if typ != obuSequenceHeader {
			at = start + int(size)
			continue
		}
		b := &bits{b: out[start : start+int(size)]}
		b.read(4)
		if b.read(1) != 1 {
			t.Fatal("not a reduced sequence header")
		}
		b.read(5)
		widthBits, heightBits := int(b.read(4))+1, int(b.read(4))+1
		b.skip(widthBits + heightBits + 3)
		b.b[b.pos/8] |= 0x80 >> (b.pos % 8)
		return out
	}
	t.Fatal("no sequence header")
	return nil
}

func TestCheckAVIF_SuperResolution(t *testing.T) {
	config, data := testPicture(t, "av-quad.avif", "av1C")
	file := func(data []byte) []byte {
		return buildTestHEIF("avif", 1, []testItem{{"av01", data, []byte{0x81, 2}}},
			[][]byte{config, testIspe(64, 48)}, nil, 0)
	}
	if _, _, err := checkAVIF(file(data)); err != nil {
		t.Fatalf("without super-resolution: %v", err)
	}
	_, _, err := checkAVIF(file(withSuperRes(t, data)))
	wantUnreadable(t, err)
}
