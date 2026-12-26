package attachments

import (
	"errors"
	"testing"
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
