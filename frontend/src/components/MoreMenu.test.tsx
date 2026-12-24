import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { MoreMenu } from './MoreMenu'

// doc/gui/design.md, "Common parts" and "Accessibility": the ⋯ button is an
// icon button, so it carries its name; every icon button has one. The open
// list is MenuList's markup, pinned in MenuList.test.tsx; the ordering rule
// is lib/menuItems.test.ts.
describe('the ⋯ button of the new look', () => {
  test('it is an icon button with its name, collapsed by default', () => {
    const html = renderToStaticMarkup(
      <MoreMenu label="More actions for Main engine" items={[{ label: 'Report', href: '/x' }]} />,
    )
    expect(html).toMatch(/<button type="button" class="icon-button" aria-label="More actions for Main engine"/)
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('aria-haspopup="menu"')
    expect(html).toContain('aria-hidden="true"')
  })

  test('the menu is not in the markup while closed', () => {
    const html = renderToStaticMarkup(
      <MoreMenu label="More actions" items={[{ label: 'Report', href: '/x' }]} />,
    )
    expect(html).not.toContain('role="menu"')
    expect(html).not.toContain('Report')
  })
})
