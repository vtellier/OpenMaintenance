package attachments

import (
	"image"
	"math"
)

// Issue #363, slice 3 (doc/file-storage.md, "HEIC and AVIF photos"; ADR
// 0016): the colour a HEIC declares — its matrix and range in the nclx
// description, Display P3 by colour codes or ICC profile, its bit depth,
// its alpha — is converted to what the JPEG carries: full-range BT.601,
// 8 bits per channel, sRGB, transparency composited on white. Go reads
// YCbCr planes as full-range BT.601 whatever the file signals, so a file
// declaring anything else needs its matrix and range applied here, a few
// rows at a time, on the planes — never through a full RGB copy. The
// transfer code is not undone: HDR data is dropped, the samples read as
// they are.

// matrixIdentity is the matrix code of planes that hold G, B and R.
const matrixIdentity = 0

// yuvCoeffs answers the luma coefficients of a CICP matrix code. Code 2
// (unspecified), the BT.601 codes and anything this converter does not know
// read as BT.601, as the decoder library reads them.
func yuvCoeffs(matrix uint16) (kr, kg, kb float64) {
	kr, kb = 0.299, 0.114
	switch matrix {
	case 1: // BT.709
		kr, kb = 0.2126, 0.0722
	case 4: // FCC
		kr, kb = 0.30, 0.11
	case 7: // SMPTE 240M
		kr, kb = 0.212, 0.087
	case 9: // BT.2020, non-constant luminance
		kr, kb = 0.2627, 0.0593
	}
	return kr, 1 - kr - kb, kb
}

// matrixNeedsConversion reports whether the matrix code is one whose
// coefficients differ from BT.601's.
func matrixNeedsConversion(matrix uint16) bool {
	switch matrix {
	case matrixIdentity, 1, 4, 7, 9:
		return true
	}
	return false
}

// isDisplayP3 reports whether the file declares Display P3 primaries. An
// ICC profile, when the file carries one, is the more specific declaration
// and wins over the colour codes; without one, the CICP primaries codes
// 11 and 12 — under which the files this converter meets declare P3 — do.
// Any other profile reads as sRGB.
func isDisplayP3(ci colourInfo) bool {
	if len(ci.icc) > 0 {
		return iccIsDisplayP3(ci.icc)
	}
	return ci.primaries == 11 || ci.primaries == 12
}

// p3ToSRGB is the linear-light matrix converting Display P3 to sRGB, both
// against D65, derived from their RGB to XYZ colorant matrices.
var p3ToSRGB = mul3x3(inv3x3(srgbToXYZ), p3ToXYZ)

// srgbToXYZ and p3ToXYZ are the RGB to XYZ matrices of sRGB and Display P3
// against D65, one row per XYZ component, one column per RGB channel.
var (
	srgbToXYZ = [3][3]float64{
		{0.4123907992659595, 0.3575843393838780, 0.1804807884018343},
		{0.2126390058715104, 0.7151686787677559, 0.0721519976133325},
		{0.0193308287195185, 0.1191947797946260, 0.9505321522496607},
	}
	p3ToXYZ = [3][3]float64{
		{0.4865709486482162, 0.2656676931690931, 0.1982172852343625},
		{0.2289745640697488, 0.6917385749948326, 0.0792869147678724},
		{0.0000000000000000, 0.0451133818568513, 1.0439443953797178},
	}
)

// The sRGB transfer curve, in lookup tables: Display P3 shares it, so the
// primaries conversion decodes to linear light, applies the matrix and
// encodes back. The tables are indexed by the quantised input; their
// rounding stays far inside one 8-bit step.
var (
	srgbDecodeLUT [4096]float64
	srgbEncodeLUT [16384]float64
)

func init() {
	for i := range srgbDecodeLUT {
		srgbDecodeLUT[i] = srgbToLinear(float64(i) / float64(len(srgbDecodeLUT)-1))
	}
	for i := range srgbEncodeLUT {
		srgbEncodeLUT[i] = linearToSRGB(float64(i) / float64(len(srgbEncodeLUT)-1))
	}
}

func srgbToLinear(c float64) float64 {
	if c <= 0.04045 {
		return c / 12.92
	}
	return math.Pow((c+0.055)/1.055, 2.4)
}

func linearToSRGB(l float64) float64 {
	if l <= 0.0031308 {
		return 12.92 * l
	}
	return 1.055*math.Pow(l, 1/2.4) - 0.055
}

// p3Convert answers one pixel, r g b in Display P3's gamma-encoded
// primaries, converted to sRGB's.
func p3Convert(r, g, b float64) (float64, float64, float64) {
	lr := srgbDecodeLUT[lutIndex(r, len(srgbDecodeLUT))]
	lg := srgbDecodeLUT[lutIndex(g, len(srgbDecodeLUT))]
	lb := srgbDecodeLUT[lutIndex(b, len(srgbDecodeLUT))]
	m := p3ToSRGB
	xr := m[0][0]*lr + m[0][1]*lg + m[0][2]*lb
	xg := m[1][0]*lr + m[1][1]*lg + m[1][2]*lb
	xb := m[2][0]*lr + m[2][1]*lg + m[2][2]*lb
	return srgbEncodeLUT[lutIndex(xr, len(srgbEncodeLUT))],
		srgbEncodeLUT[lutIndex(xg, len(srgbEncodeLUT))],
		srgbEncodeLUT[lutIndex(xb, len(srgbEncodeLUT))]
}

// lutIndex quantises v, clamped to [0, 1], to a lookup table index.
func lutIndex(v float64, n int) int {
	if v <= 0 {
		return 0
	}
	if v >= 1 {
		return n - 1
	}
	return int(v*float64(n-1) + 0.5)
}

// mul3x3 answers a × b for 3x3 row-major matrices.
func mul3x3(a, b [3][3]float64) [3][3]float64 {
	var out [3][3]float64
	for i := 0; i < 3; i++ {
		for j := 0; j < 3; j++ {
			for k := 0; k < 3; k++ {
				out[i][j] += a[i][k] * b[k][j]
			}
		}
	}
	return out
}

// inv3x3 answers the inverse of a 3x3 row-major matrix.
func inv3x3(m [3][3]float64) [3][3]float64 {
	det := m[0][0]*(m[1][1]*m[2][2]-m[1][2]*m[2][1]) -
		m[0][1]*(m[1][0]*m[2][2]-m[1][2]*m[2][0]) +
		m[0][2]*(m[1][0]*m[2][1]-m[1][1]*m[2][0])
	var out [3][3]float64
	out[0][0] = (m[1][1]*m[2][2] - m[1][2]*m[2][1]) / det
	out[0][1] = (m[0][2]*m[2][1] - m[0][1]*m[2][2]) / det
	out[0][2] = (m[0][1]*m[1][2] - m[0][2]*m[1][1]) / det
	out[1][0] = (m[1][2]*m[2][0] - m[1][0]*m[2][2]) / det
	out[1][1] = (m[0][0]*m[2][2] - m[0][2]*m[2][0]) / det
	out[1][2] = (m[0][2]*m[1][0] - m[0][0]*m[1][2]) / det
	out[2][0] = (m[1][0]*m[2][1] - m[1][1]*m[2][0]) / det
	out[2][1] = (m[0][1]*m[2][0] - m[0][0]*m[2][1]) / det
	out[2][2] = (m[0][0]*m[1][1] - m[0][1]*m[1][0]) / det
	return out
}

// jpegImage answers img ready for the JPEG encoder: the colour the file
// declares applied — matrix and range, Display P3 to sRGB, more than 8 bits
// reduced to 8 — and transparency composited on white. A colour picture comes
// out in 4:2:0 planes, which is what the encoder writes; one already so, in
// full-range BT.601 and sRGB, is answered unchanged.
func jpegImage(img image.Image, ci colourInfo) image.Image {
	p3 := isDisplayP3(ci)
	switch m := img.(type) {
	case *image.Gray:
		if ci.fullRange {
			return img
		}
		return expandGrayRange(m)
	case *image.YCbCr:
		if !p3 && !matrixNeedsConversion(ci.matrix) && ci.fullRange && m.SubsampleRatio == image.YCbCrSubsampleRatio420 {
			return img
		}
		return convertYCbCrPlanes(m, nil, ci, p3)
	case *image.NYCbCrA:
		return convertYCbCrPlanes(&m.YCbCr, m, ci, p3)
	case *image.NRGBA64:
		return convertNRGBA64(m, p3)
	case *image.NRGBA:
		return convertNRGBA(m, p3)
	}
	// A type this package does not know goes to the encoder as it is; its
	// generic path reads the pixels through the colour model.
	return img
}

// expandGrayRange answers a monochrome picture whose samples are limited
// range with them expanded to the full range the JPEG carries.
func expandGrayRange(m *image.Gray) *image.Gray {
	var lut [256]uint8
	for i := range lut {
		lut[i] = clampByte((float64(i) - 16) * 255 / 219)
	}
	b := m.Bounds()
	w, h := b.Dx(), b.Dy()
	out := image.NewGray(image.Rect(0, 0, w, h))
	y0 := m.PixOffset(b.Min.X, b.Min.Y)
	for y := 0; y < h; y++ {
		row := m.Pix[y0+y*m.Stride : y0+y*m.Stride+w]
		orow := out.Pix[y*out.Stride : y*out.Stride+w]
		for x, v := range row {
			orow[x] = lut[v]
		}
	}
	return out
}

// convertYCbCrPlanes answers the YCbCr picture m — with its alpha plane
// when alpha is not nil — converted to full-range BT.601 4:2:0 planes, a
// few rows at a time.
func convertYCbCrPlanes(m *image.YCbCr, alpha *image.NYCbCrA, ci colourInfo, p3 bool) *image.YCbCr {
	b := m.Bounds()
	w, h := b.Dx(), b.Dy()
	kr, kg, kb := yuvCoeffs(ci.matrix)
	crCoef, cbCoef := 2*(1-kr), 2*(1-kb)

	biasY, rangeY := 0.0, 255.0
	biasUV, rangeUV := 128.0, 255.0
	if !ci.fullRange {
		biasY, rangeY = 16, 219
		biasUV, rangeUV = 128, 224
	}

	y0 := m.YOffset(b.Min.X, b.Min.Y)
	c0 := m.COffset(b.Min.X, b.Min.Y)
	sx, sy := chromaShift(m.SubsampleRatio)
	var a0 int
	if alpha != nil {
		ab := alpha.Bounds()
		a0 = alpha.AOffset(ab.Min.X, ab.Min.Y)
	}

	identity := ci.matrix == matrixIdentity && m.SubsampleRatio == image.YCbCrSubsampleRatio444

	return convertWalk(w, h, p3, func(x, y int) (r, g, bl, a float64) {
		a = 1
		if alpha != nil {
			a = float64(alpha.A[a0+y*alpha.AStride+x]) / 255
		}
		if identity {
			co := c0 + y*m.CStride + x
			sample := func(v uint8) float64 { return (float64(v) - biasY) / rangeY }
			return sample(m.Cr[co]), sample(m.Y[y0+y*m.YStride+x]), sample(m.Cb[co]), a
		}
		yv := (float64(m.Y[y0+y*m.YStride+x]) - biasY) / rangeY
		co := c0 + (y/sy)*m.CStride + (x / sx)
		u := (float64(m.Cb[co]) - biasUV) / rangeUV
		v := (float64(m.Cr[co]) - biasUV) / rangeUV
		r = yv + crCoef*v
		bl = yv + cbCoef*u
		g = (yv - kr*r - kb*bl) / kg
		return r, g, bl, a
	})
}

// convertNRGBA64 answers a 16-bit interleaved picture — the decoder's
// output above 8 bits, its matrix and range already applied — reduced to
// the JPEG's 8-bit full-range BT.601 planes.
func convertNRGBA64(m *image.NRGBA64, p3 bool) *image.YCbCr {
	b := m.Bounds()
	w, h := b.Dx(), b.Dy()
	p0 := m.PixOffset(b.Min.X, b.Min.Y)
	return convertWalk(w, h, p3, func(x, y int) (r, g, bl, a float64) {
		o := p0 + y*m.Stride + x*8
		r = float64(uint16(m.Pix[o])<<8|uint16(m.Pix[o+1])) / 65535
		g = float64(uint16(m.Pix[o+2])<<8|uint16(m.Pix[o+3])) / 65535
		bl = float64(uint16(m.Pix[o+4])<<8|uint16(m.Pix[o+5])) / 65535
		a = float64(uint16(m.Pix[o+6])<<8|uint16(m.Pix[o+7])) / 65535
		return r, g, bl, a
	})
}

// convertNRGBA answers an 8-bit interleaved picture the same way.
func convertNRGBA(m *image.NRGBA, p3 bool) *image.YCbCr {
	b := m.Bounds()
	w, h := b.Dx(), b.Dy()
	p0 := m.PixOffset(b.Min.X, b.Min.Y)
	return convertWalk(w, h, p3, func(x, y int) (r, g, bl, a float64) {
		o := p0 + y*m.Stride + x*4
		r = float64(m.Pix[o]) / 255
		g = float64(m.Pix[o+1]) / 255
		bl = float64(m.Pix[o+2]) / 255
		a = float64(m.Pix[o+3]) / 255
		return r, g, bl, a
	})
}

// convertWalk runs the colour conversion over a w x h picture, one pixel at
// a time from next — r, g, b normalized in the file's own primaries, a the
// opacity — and answers full-range BT.601 4:2:0 planes: Display P3 converted
// to sRGB, transparency composited on white, chroma box-averaged over each
// 2x2 luma block, as the JPEG itself stores it.
func convertWalk(w, h int, p3 bool, next func(x, y int) (r, g, b, a float64)) *image.YCbCr {
	out := image.NewYCbCr(image.Rect(0, 0, w, h), image.YCbCrSubsampleRatio420)
	cw := (w + 1) / 2
	sumCb := make([]float64, cw)
	sumCr := make([]float64, cw)
	cnt := make([]float64, cw)

	flush := func(cy int) {
		for cx := 0; cx < cw; cx++ {
			if cnt[cx] == 0 {
				continue
			}
			o := cy*out.CStride + cx
			out.Cb[o] = clampByte(128 + sumCb[cx]/cnt[cx]*255)
			out.Cr[o] = clampByte(128 + sumCr[cx]/cnt[cx]*255)
			sumCb[cx], sumCr[cx], cnt[cx] = 0, 0, 0
		}
	}

	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			r, g, b, a := next(x, y)
			r = clamp01(r)
			g = clamp01(g)
			b = clamp01(b)
			if p3 {
				r, g, b = p3Convert(r, g, b)
			}
			if a < 1 {
				// Transparency on white, as the small copies do.
				r = r*a + 1 - a
				g = g*a + 1 - a
				b = b*a + 1 - a
			}
			// To the JPEG's full-range BT.601.
			yv := 0.299*r + 0.587*g + 0.114*b
			u := (b - yv) / 1.772
			v := (r - yv) / 1.402
			out.Y[y*out.YStride+x] = clampByte(yv * 255)
			cx := x / 2
			sumCb[cx] += u
			sumCr[cx] += v
			cnt[cx]++
		}
		if y%2 == 1 || y == h-1 {
			flush(y / 2)
		}
	}
	return out
}

func clamp01(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return v
}

// clampByte answers v rounded to the nearest byte, clamped to [0, 255].
func clampByte(v float64) uint8 {
	if v <= 0 {
		return 0
	}
	if v >= 255 {
		return 255
	}
	return uint8(v + 0.5)
}
