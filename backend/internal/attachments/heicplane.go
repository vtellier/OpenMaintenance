package attachments

import (
	"encoding/binary"
	"image"
	"image/draw"
)

// Issue #363, slice 3 (doc/file-storage.md, "HEIC and AVIF photos"; ADR
// 0016): the geometry a HEIC carries — its clean aperture, rotation and
// mirroring — is applied to the colour planes themselves, never through a
// full RGBA copy: an iPhone portrait photo is always rotated, and the RGBA
// copy would not fit the memory a conversion may take. The EXIF orientation
// is only a fallback for a file that carries no irot or imir box.

// The mirror of a turn, in the imir box's units.
const (
	// mirrorNone is no mirror.
	mirrorNone = iota
	// mirrorTopBottom flips the picture top to bottom (imir axis 0).
	mirrorTopBottom
	// mirrorLeftRight flips the picture left to right (imir axis 1).
	mirrorLeftRight
)

// turn is a rotation by angle quarter-turns anti-clockwise — the irot box's
// units, so 1 is 90° counter-clockwise, 2 is 180°, 3 is 90° clockwise —
// then a mirror, in the order MIAF composes the boxes.
type turn struct {
	angle  int
	mirror int
}

// turnFromEXIF maps an EXIF orientation to the turn that rights the picture:
// a quarter-turn count plus an optional mirror, composed in the boxes'
// order (turn, then mirror). Anything outside 1..8 is the identity.
func turnFromEXIF(orientation int) turn {
	switch orientation {
	case 2:
		return turn{0, mirrorLeftRight}
	case 3:
		return turn{2, mirrorNone}
	case 4:
		return turn{0, mirrorTopBottom}
	case 5:
		return turn{1, mirrorTopBottom}
	case 6:
		return turn{3, mirrorNone}
	case 7:
		return turn{3, mirrorTopBottom}
	case 8:
		return turn{1, mirrorNone}
	}
	return turn{}
}

// source maps a destination pixel of the turned picture back to its source
// pixel, the mirror applied in the turned picture's own coordinates first,
// then the rotation undone. w, h are the source dimensions.
func (t turn) source(x, y, w, h int) (sx, sy int) {
	W, H := w, h
	if t.angle&1 != 0 {
		W, H = h, w
	}
	u, v := x, y
	switch t.mirror {
	case mirrorTopBottom:
		v = H - 1 - y
	case mirrorLeftRight:
		u = W - 1 - x
	}
	switch t.angle {
	case 1: // 90° counter-clockwise: dst(u,v) = src(w-1-v, u)
		return w - 1 - v, u
	case 2: // 180°
		return w - 1 - u, h - 1 - v
	case 3: // 90° clockwise: dst(u,v) = src(v, h-1-u)
		return v, h - 1 - u
	}
	return u, v
}

// turnedSize answers the dimensions of a w x h picture turned by t.
func (t turn) turnedSize(w, h int) (W, H int) {
	if t.angle&1 != 0 {
		return h, w
	}
	return w, h
}

// chromaDims answers the chroma plane dimensions of a w x h luma picture at
// the given subsample ratio, as Go's image package sizes them.
func chromaDims(ratio image.YCbCrSubsampleRatio, w, h int) (cw, ch int) {
	switch ratio {
	case image.YCbCrSubsampleRatio422:
		return (w + 1) / 2, h
	case image.YCbCrSubsampleRatio420:
		return (w + 1) / 2, (h + 1) / 2
	case image.YCbCrSubsampleRatio440:
		return w, (h + 1) / 2
	case image.YCbCrSubsampleRatio411:
		return (w + 3) / 4, h
	case image.YCbCrSubsampleRatio410:
		return (w + 3) / 4, (h + 1) / 2
	}
	return w, h
}

// chromaShift answers how a luma coordinate maps to its chroma sample at
// the given subsample ratio: the divisors of x and y.
func chromaShift(ratio image.YCbCrSubsampleRatio) (sx, sy int) {
	switch ratio {
	case image.YCbCrSubsampleRatio422:
		return 2, 1
	case image.YCbCrSubsampleRatio420:
		return 2, 2
	case image.YCbCrSubsampleRatio440:
		return 1, 2
	case image.YCbCrSubsampleRatio411:
		return 4, 1
	case image.YCbCrSubsampleRatio410:
		return 4, 2
	}
	return 1, 1
}

// rotatePlane turns one interleaved plane of w x h pixels of psize bytes
// each, and answers the new plane, its stride and its dimensions.
func rotatePlane(src []byte, stride, w, h, psize int, t turn) (dst []byte, dstride, dw, dh int) {
	dw, dh = t.turnedSize(w, h)
	dst = make([]byte, dw*dh*psize)
	dstride = dw * psize
	for y := 0; y < dh; y++ {
		drow := dst[y*dstride:]
		for x := 0; x < dw; x++ {
			sx, sy := t.source(x, y, w, h)
			soff := sy*stride + sx*psize
			doff := x * psize
			copy(drow[doff:doff+psize], src[soff:soff+psize])
		}
	}
	return dst, dstride, dw, dh
}

// rotatePlanes answers img turned by t, kept in its own colour planes: a
// YCbCr stays a YCbCr, a Gray stays a Gray, an interleaved picture keeps its
// type — never an RGBA copy. The identity turn gives img back untouched.
func rotatePlanes(img image.Image, t turn) image.Image {
	if t.angle == 0 && t.mirror == mirrorNone {
		return img
	}
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	if w == 0 || h == 0 {
		return img
	}

	switch m := img.(type) {
	case *image.YCbCr:
		return rotateYCbCr(m, t)
	case *image.NYCbCrA:
		yc := rotateYCbCr(&m.YCbCr, t)
		a0 := m.AOffset(b.Min.X, b.Min.Y)
		a, astride, _, _ := rotatePlane(m.A[a0:], m.AStride, w, h, 1, t)
		return &image.NYCbCrA{YCbCr: *yc, A: a, AStride: astride}
	case *image.Gray:
		pix, stride, dw, dh := rotatePlane(m.Pix[m.PixOffset(b.Min.X, b.Min.Y):], m.Stride, w, h, 1, t)
		return &image.Gray{Pix: pix, Stride: stride, Rect: image.Rect(0, 0, dw, dh)}
	case *image.NRGBA:
		pix, stride, dw, dh := rotatePlane(m.Pix[m.PixOffset(b.Min.X, b.Min.Y):], m.Stride, w, h, 4, t)
		return &image.NRGBA{Pix: pix, Stride: stride, Rect: image.Rect(0, 0, dw, dh)}
	case *image.NRGBA64:
		pix, stride, dw, dh := rotatePlane(m.Pix[m.PixOffset(b.Min.X, b.Min.Y):], m.Stride, w, h, 8, t)
		return &image.NRGBA64{Pix: pix, Stride: stride, Rect: image.Rect(0, 0, dw, dh)}
	}

	// A type this package does not know is turned through an NRGBA copy —
	// correctness before memory on a path no decoder takes.
	nrgba := image.NewNRGBA(image.Rect(0, 0, w, h))
	draw.Draw(nrgba, nrgba.Bounds(), img, b.Min, draw.Src)
	pix, stride, dw, dh := rotatePlane(nrgba.Pix, nrgba.Stride, w, h, 4, t)
	return &image.NRGBA{Pix: pix, Stride: stride, Rect: image.Rect(0, 0, dw, dh)}
}

// rotateYCbCr turns a YCbCr picture plane by plane. A quarter turn swaps
// the chroma siting of a 4:2:2 or 4:4:0 picture, which no subsample ratio
// describes, so those are raised to 4:4:4 first; 4:4:4 and 4:2:0 turn
// within their own ratio.
func rotateYCbCr(m *image.YCbCr, t turn) *image.YCbCr {
	b := m.Bounds()
	w, h := b.Dx(), b.Dy()
	ratio := m.SubsampleRatio
	if t.angle&1 != 0 && ratio != image.YCbCrSubsampleRatio444 && ratio != image.YCbCrSubsampleRatio420 {
		m = raiseTo444(m, w, h)
		ratio = image.YCbCrSubsampleRatio444
		b = m.Bounds()
		w, h = b.Dx(), b.Dy()
	}

	y0 := m.YOffset(b.Min.X, b.Min.Y)
	c0 := m.COffset(b.Min.X, b.Min.Y)
	y, ystride, dw, dh := rotatePlane(m.Y[y0:], m.YStride, w, h, 1, t)
	cw, ch := chromaDims(ratio, w, h)
	cb, cstride, _, _ := rotatePlane(m.Cb[c0:], m.CStride, cw, ch, 1, t)
	cr, _, _, _ := rotatePlane(m.Cr[c0:], m.CStride, cw, ch, 1, t)
	return &image.YCbCr{
		Y:              y,
		Cb:             cb,
		Cr:             cr,
		YStride:        ystride,
		CStride:        cstride,
		SubsampleRatio: ratio,
		Rect:           image.Rect(0, 0, dw, dh),
	}
}

// raiseTo444 answers m with its chroma planes expanded to the luma
// resolution by replicating each sample over its footprint.
func raiseTo444(m *image.YCbCr, w, h int) *image.YCbCr {
	b := m.Bounds()
	sx, sy := chromaShift(m.SubsampleRatio)
	y0 := m.YOffset(b.Min.X, b.Min.Y)
	c0 := m.COffset(b.Min.X, b.Min.Y)
	ys := m.Y[y0:]
	cbs := m.Cb[c0:]
	crs := m.Cr[c0:]
	cb := make([]byte, w*h)
	cr := make([]byte, w*h)
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			ci := (y/sy)*m.CStride + (x / sx)
			if ci >= len(cbs) {
				ci = len(cbs) - 1
			}
			cb[y*w+x] = cbs[ci]
			cr[y*w+x] = crs[ci]
		}
	}
	y := make([]byte, w*h)
	for yy := 0; yy < h; yy++ {
		copy(y[yy*w:], ys[yy*m.YStride:yy*m.YStride+w])
	}
	return &image.YCbCr{
		Y:              y,
		Cb:             cb,
		Cr:             cr,
		YStride:        w,
		CStride:        w,
		SubsampleRatio: image.YCbCrSubsampleRatio444,
		Rect:           image.Rect(0, 0, w, h),
	}
}

// cropPlanes answers img cropped to the rectangle (x, y, cw, ch) as a view
// over its own planes — no copy — re-based to (0, 0).
func cropPlanes(img image.Image, x, y, cw, ch int) image.Image {
	rect := image.Rect(0, 0, cw, ch)
	switch m := img.(type) {
	case *image.YCbCr:
		y0 := m.YOffset(x, y)
		c0 := m.COffset(x, y)
		return &image.YCbCr{
			Y:              m.Y[y0:],
			Cb:             m.Cb[c0:],
			Cr:             m.Cr[c0:],
			YStride:        m.YStride,
			CStride:        m.CStride,
			SubsampleRatio: m.SubsampleRatio,
			Rect:           rect,
		}
	case *image.NYCbCrA:
		yc := cropPlanes(&m.YCbCr, x, y, cw, ch).(*image.YCbCr)
		a0 := m.AOffset(x, y)
		return &image.NYCbCrA{YCbCr: *yc, A: m.A[a0:], AStride: m.AStride}
	case *image.Gray:
		return &image.Gray{Pix: m.Pix[m.PixOffset(x, y):], Stride: m.Stride, Rect: rect}
	case *image.NRGBA:
		return &image.NRGBA{Pix: m.Pix[m.PixOffset(x, y):], Stride: m.Stride, Rect: rect}
	case *image.NRGBA64:
		return &image.NRGBA64{Pix: m.Pix[m.PixOffset(x, y):], Stride: m.Stride, Rect: rect}
	}

	nrgba := image.NewNRGBA(rect)
	draw.Draw(nrgba, rect, img, image.Pt(x, y), draw.Src)
	return nrgba
}

// cleanAperture is the aperture arithmetic of the clap box: eight signed
// fractions giving the clean width and height and the offsets of the
// aperture's centre from the picture's centre. The rectangle must divide
// exactly and lie inside the w x h picture. It mirrors what the decoder
// library computes, so a caller can tell an aperture the decoder already
// applied (the arithmetic against the decoded size then answers the whole
// picture or fails) from one it left to the caller.
func cleanAperture(clap [8]uint32, w, h int) (x, y, cw, ch int, ok bool) {
	widthN, widthD := int64(int32(clap[0])), int64(int32(clap[1]))
	heightN, heightD := int64(int32(clap[2])), int64(int32(clap[3]))
	horizN, horizD := int64(int32(clap[4])), int64(int32(clap[5]))
	vertN, vertD := int64(int32(clap[6])), int64(int32(clap[7]))

	if widthD <= 0 || heightD <= 0 || horizD <= 0 || vertD <= 0 ||
		widthN < 0 || heightN < 0 {
		return 0, 0, 0, 0, false
	}
	if widthN%widthD != 0 || heightN%heightD != 0 {
		return 0, 0, 0, 0, false
	}
	clapW, clapH := widthN/widthD, heightN/heightD

	numX := int64(w)*horizD + 2*horizN - clapW*horizD
	denX := 2 * horizD
	numY := int64(h)*vertD + 2*vertN - clapH*vertD
	denY := 2 * vertD
	if numX%denX != 0 || numY%denY != 0 {
		return 0, 0, 0, 0, false
	}
	x64, y64 := numX/denX, numY/denY

	if x64 < 0 || y64 < 0 || clapW <= 0 || clapH <= 0 ||
		x64+clapW > int64(w) || y64+clapH > int64(h) {
		return 0, 0, 0, 0, false
	}
	return int(x64), int(y64), int(clapW), int(clapH), true
}

// iccIsDisplayP3 reports whether an ICC profile's colourants are Display
// P3's, whether written against D65 or adapted to the D50 illuminant, as
// real profiles write them. Anything unreadable, and every other profile,
// is not Display P3 — and is read as sRGB.
func iccIsDisplayP3(icc []byte) bool {
	r, g, b, ok := iccColorants(icc)
	if !ok {
		return false
	}
	for _, ref := range []struct{ r, g, b [3]float64 }{
		// Display P3's colorants against D65.
		{
			[3]float64{0.486572265625, 0.228973388671875, 0},
			[3]float64{0.2656707763671875, 0.691741943359375, 0.0451202392578125},
			[3]float64{0.198211669921875, 0.07928466796875, 1.0439453125},
		},
		// The same primaries adapted to D50, as profile writers store them.
		{
			[3]float64{0.5151, 0.2412, -0.0010},
			[3]float64{0.2919, 0.6922, 0.0419},
			[3]float64{0.1572, 0.0666, 0.7845},
		},
	} {
		if colorantsNear(r, ref.r) && colorantsNear(g, ref.g) && colorantsNear(b, ref.b) {
			return true
		}
	}
	return false
}

// colorantsNear reports whether two XYZ colorants agree within the
// tolerance a profile writer's rounding stays inside, yet far tighter than
// the distance between Display P3's and sRGB's primaries.
func colorantsNear(a, b [3]float64) bool {
	const tol = 0.01
	for i := 0; i < 3; i++ {
		d := a[i] - b[i]
		if d < -tol || d > tol {
			return false
		}
	}
	return true
}

// iccColorants reads the rXYZ, gXYZ and bXYZ tags of an ICC profile.
func iccColorants(icc []byte) (r, g, b [3]float64, ok bool) {
	if len(icc) < 132 || string(icc[36:40]) != "acsp" {
		return r, g, b, false
	}
	n := int(binary.BigEndian.Uint32(icc[128:132]))
	if n <= 0 || n > 1<<20 || 132+12*n > len(icc) {
		return r, g, b, false
	}
	var found [3]bool
	var out [3]*[3]float64
	out[0], out[1], out[2] = &r, &g, &b
	sigs := []string{"rXYZ", "gXYZ", "bXYZ"}
	for i := 0; i < n; i++ {
		entry := icc[132+12*i : 132+12*i+12]
		sig := string(entry[0:4])
		j := -1
		for k, s := range sigs {
			if sig == s {
				j = k
				break
			}
		}
		if j < 0 || found[j] {
			continue
		}
		off := int(binary.BigEndian.Uint32(entry[4:8]))
		size := int(binary.BigEndian.Uint32(entry[8:12]))
		if size < 20 || off < 0 || off+20 > len(icc) {
			continue
		}
		if string(icc[off:off+4]) != "XYZ " {
			continue
		}
		for c := 0; c < 3; c++ {
			v := int32(binary.BigEndian.Uint32(icc[off+8+4*c : off+12+4*c]))
			(*out[j])[c] = float64(v) / 65536
		}
		found[j] = true
	}
	return r, g, b, found[0] && found[1] && found[2]
}
