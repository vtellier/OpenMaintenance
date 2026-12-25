package main

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"math"
)

// winchPhoto draws the demo photo: a winch seen from above on a teak deck. It
// is drawn here so the repository holds no binary asset.
func winchPhoto() ([]byte, error) {
	const w, h = 1200, 900
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	steel := func(light float64) color.RGBA {
		v := uint8(math.Max(0, math.Min(255, light)))
		return color.RGBA{v, uint8(math.Min(255, float64(v)+4)), uint8(math.Min(255, float64(v)+10)), 255}
	}
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			// Planks of teak, a dark seam between two.
			plank := y / 90
			shade := float64((plank*37)%23) + 6*math.Sin(float64(x+plank*211)/41)
			c := color.RGBA{uint8(166 + shade), uint8(116 + shade), uint8(70 + shade/2), 255}
			if y%90 < 6 {
				c = color.RGBA{52, 36, 26, 255}
			}

			dx, dy := float64(x-w/2), float64(y-h/2)
			r, a := math.Hypot(dx, dy), math.Atan2(dy, dx)
			lit := 60 * math.Cos(a+2.3)
			switch {
			case math.Hypot(dx-30, dy-36) < 330 && r >= 320:
				c = color.RGBA{c.R / 2, c.G / 2, c.B / 2, 255} // shadow
			case r < 46:
				c = steel(90 + lit/2)
			case r < 120:
				c = steel(185 + lit)
			case r < 135:
				c = steel(95)
			case r < 250:
				c = steel(160 + lit + 14*math.Sin(r/5))
			case r < 320:
				c = steel(195 + lit)
				if math.Mod(a+math.Pi, math.Pi/12) < math.Pi/48 && r > 262 && r < 306 {
					c = steel(80)
				}
			}
			img.SetRGBA(x, y, c)
		}
	}
	var out bytes.Buffer
	err := jpeg.Encode(&out, img, &jpeg.Options{Quality: 85})
	return out.Bytes(), err
}
