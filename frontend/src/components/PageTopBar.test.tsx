import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { PageTopBar } from './PageTopBar'

// doc/gui/design.md, "Common parts" and navigation.md, "Pages below a
// section": on a page below a section, a top bar with Back and the name of
// where it leads, then Edit and the ⋯ menu.
describe('the page top bar of the new look', () => {
  const html = renderToStaticMarkup(
    <PageTopBar back={{ href: '/s/my-space/equipments', label: 'Equipment' }}>
      <button type="button" className="icon-button" aria-label="Edit">✎</button>
      <button type="button" className="icon-button" aria-label="More actions">⋯</button>
    </PageTopBar>,
  )

  test('Back is a link to where it leads, named by that place', () => {
    expect(html).toContain('class="topbar"')
    expect(html).toMatch(/<a class="topbar__back" href="\/s\/my-space\/equipments">/)
    expect(html).toContain('class="topbar__back-label"')
    expect(html).toContain('Equipment')
  })

  test('the back icon is decorative, the name carries the meaning', () => {
    expect(html).toContain('aria-hidden="true"')
  })

  test('the actions come after Back, on the right', () => {
    expect(html).toContain('class="topbar__actions"')
    expect(html.indexOf('topbar__back')).toBeLessThan(html.indexOf('topbar__actions'))
    expect(html).toContain('aria-label="Edit"')
    expect(html).toContain('aria-label="More actions"')
  })

  test('a bar without actions renders none', () => {
    const without = renderToStaticMarkup(<PageTopBar back={{ href: '/s/my-space', label: 'Home' }} />)
    expect(without).not.toContain('topbar__actions')
  })
})
