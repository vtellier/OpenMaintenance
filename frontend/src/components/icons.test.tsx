import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { Icon, iconNames } from './icons'

// doc/gui/design.md, "Type, shape and pictures": "Icons are drawn as inline
// SVG lines in one file of the app. No icon library." The set and the
// drawings are the ones of the approved prototype, plus `tick` and `info`,
// added by #361 (answer 1) for Home's green and info Do next messages, and
// `image`, added by #363 for a chosen photo the browser cannot display, none
// of which the approved prototype has.
describe('the icon file', () => {
  test('the set is the one of the approved prototype, plus tick, info (#361) and image (#363)', () => {
    expect([...iconNames].sort()).toEqual(
      ['back', 'box', 'check', 'clock', 'down', 'edit', 'file', 'gear', 'home', 'image', 'info', 'more', 'pause', 'plus', 'print', 'right', 'search', 'tick', 'warn', 'x'].sort(),
    )
  })

  test('every icon is an inline SVG line drawing that takes the text color', () => {
    for (const name of iconNames) {
      const html = renderToStaticMarkup(<Icon name={name} />)
      expect(html, name).toMatch(/^<svg/)
      expect(html, name).toContain('viewBox="0 0 24 24"')
      expect(html, name).toContain('fill="none"')
      expect(html, name).toContain('stroke="currentColor"')
      expect(html, name).toContain('stroke-linecap="round"')
      expect(html, name).toContain('stroke-linejoin="round"')
      expect(html, name).toContain('<path')
    }
  })

  test('every icon is hidden from assistive technology, next to its label', () => {
    for (const name of iconNames) {
      expect(renderToStaticMarkup(<Icon name={name} />), name).toContain('aria-hidden="true"')
    }
  })

  test('an icon is square and takes its size from the prop', () => {
    const html = renderToStaticMarkup(<Icon name="home" size={30} />)
    expect(html).toContain('width="30"')
    expect(html).toContain('height="30"')
  })

  test('an icon takes its flex rule from the stylesheet, not an inline style', () => {
    const html = renderToStaticMarkup(<Icon name="home" />)
    expect(html).not.toContain('style=')
    expect(html).toContain('class="icon"')
    const named = renderToStaticMarkup(<Icon name="home" className="star" />)
    expect(named).toContain('class="icon star"')
  })
})
