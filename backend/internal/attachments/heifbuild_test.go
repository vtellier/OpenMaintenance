package attachments

import (
	"encoding/binary"
	"os"
	"testing"
)

// The tests of the pre-decode checks (#363) build the containers they need:
// items, their properties and references, as a hostile file would put them.

// testItem is one item of a built file, its id its place in the list, from 1.
type testItem struct {
	typ   string
	data  []byte
	props []byte // ipma entries: 1-based indices, 0x80 marking them essential
}

// testRef is one reference of a built file.
type testRef struct {
	typ  string
	from int
	to   []int
}

func testBox(typ string, payload ...[]byte) []byte {
	b := make([]byte, 8)
	copy(b[4:], typ)
	for _, p := range payload {
		b = append(b, p...)
	}
	binary.BigEndian.PutUint32(b, uint32(len(b)))
	return b
}

func test16(v int) []byte { return binary.BigEndian.AppendUint16(nil, uint16(v)) }
func test32(v int) []byte { return binary.BigEndian.AppendUint32(nil, uint32(v)) }

func testIspe(w, h int) []byte { return testBox("ispe", test32(0), test32(w), test32(h)) }

func testAlphaAuxC() []byte { return testBox("auxC", test32(0), []byte(alphaURNHEVC+"\x00")) }

// testGrid is the data of a grid item.
func testGrid(rows, cols, w, h int) []byte {
	return append(append([]byte{0, 0, byte(rows - 1), byte(cols - 1)}, test16(w)...), test16(h)...)
}

// buildTestHEIF writes a file of the items, item 1 being primary unless
// primary says otherwise, followed by padding bytes in a free box.
func buildTestHEIF(brand string, primary int, items []testItem, props [][]byte, refs []testRef, padding int) []byte {
	ftyp := testBox("ftyp", []byte(brand), test32(0), []byte("mif1"+brand))
	meta := func(at int) []byte {
		iloc := append(test32(0), 0x44, 0x00)
		iloc = append(iloc, test16(len(items))...)
		infes := [][]byte{test32(0), test16(len(items))}
		ipma := [][]byte{test32(0), test32(len(items))}
		for i, it := range items {
			id := i + 1
			iloc = append(iloc, test16(id)...)
			iloc = append(iloc, test16(0)...)
			iloc = append(iloc, test16(1)...)
			iloc = append(iloc, test32(at)...)
			iloc = append(iloc, test32(len(it.data))...)
			at += len(it.data)
			infes = append(infes, testBox("infe", test32(2<<24), test16(id), test16(0), []byte(it.typ+"\x00")))
			ipma = append(ipma, test16(id), []byte{byte(len(it.props))}, it.props)
		}
		iref := [][]byte{test32(0)}
		for _, r := range refs {
			to := [][]byte{test16(r.from), test16(len(r.to))}
			for _, t := range r.to {
				to = append(to, test16(t))
			}
			iref = append(iref, testBox(r.typ, to...))
		}
		return testBox("meta", test32(0),
			testBox("pitm", test32(0), test16(primary)),
			testBox("iloc", iloc),
			testBox("iinf", infes...),
			testBox("iref", iref...),
			testBox("iprp", testBox("ipco", props...), testBox("ipma", ipma...)),
		)
	}
	out := append(append([]byte{}, ftyp...), meta(len(ftyp)+len(meta(0))+8)...)
	var data [][]byte
	for _, it := range items {
		data = append(data, it.data)
	}
	out = append(out, testBox("mdat", data...)...)
	return append(out, testBox("free", make([]byte, padding))...)
}

// testPicture takes the primary picture of a test file apart: its codec
// configuration, as a box, and its coded data.
func testPicture(t *testing.T, name, configType string) (config, data []byte) {
	t.Helper()
	b, err := os.ReadFile("../../tests/testdata/" + name)
	if err != nil {
		t.Fatalf("read %s: %v", name, err)
	}
	return pictureOf(t, b, configType)
}

// pictureOf is testPicture for a file already in memory.
func pictureOf(t *testing.T, b []byte, configType string) (config, data []byte) {
	t.Helper()
	f, ok := parseHEIF(b)
	if !ok {
		t.Fatal("parse the picture's file")
	}
	prop, ok := f.prop(f.primary, configType)
	if !ok {
		t.Fatalf("the picture has no %s", configType)
	}
	data, ok = f.itemData(f.primary)
	if !ok {
		t.Fatal("the picture has no data")
	}
	return testBox(configType, prop), data
}
