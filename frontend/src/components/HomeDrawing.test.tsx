import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { HomeDrawing } from './HomeDrawing'

// The space's drawing of Home's header (doc/spaces.md, "Drawing";
// doc/gui/dashboard.md, "Header"): boat, car, house, or none for a plain
// header. Decoration on the deep background, hidden from assistive
// technology. The boat is the drawing of the approved prototype.
describe('HomeDrawing', () => {
  test('none, or no drawing known, gives a plain header', () => {
    expect(renderToStaticMarkup(<HomeDrawing drawing="none" />)).toBe('')
    expect(renderToStaticMarkup(<HomeDrawing />)).toBe('')
  })

  test('each drawing is an inline SVG on the header, hidden from assistive technology', () => {
    for (const drawing of ['boat', 'car', 'house'] as const) {
      const html = renderToStaticMarkup(<HomeDrawing drawing={drawing} />)
      expect(html, drawing).toMatch(/^<svg/)
      expect(html, drawing).toContain('aria-hidden="true"')
      expect(html, drawing).toContain('viewBox="0 0 190 150"')
      expect(html, drawing).toContain('class="home-header__drawing"')
      expect(html, drawing).not.toContain('style=')
    }
  })

  test('the boat is the drawing of the approved prototype', () => {
    const html = renderToStaticMarkup(<HomeDrawing drawing="boat" />)
    // Its sun, its two sails and its hull on the water.
    expect(html).toContain('#ffd27a')
    expect(html).toContain('M101 20l50 82h-50z')
    expect(html).toContain('M91 34L54 102h37z')
  })

  test('the three drawings are three different pictures', () => {
    const htmls = (['boat', 'car', 'house'] as const).map(d => renderToStaticMarkup(<HomeDrawing drawing={d} />))
    expect(new Set(htmls).size).toBe(3)
  })
})
