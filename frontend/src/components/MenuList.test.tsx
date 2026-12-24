import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { MenuList } from './MenuList'

// doc/gui/design.md, "Common parts": the ⋯ menu holds the rarer actions,
// Delete last. The ordering rule itself is pinned in lib/menuItems.test.ts;
// this pins the list's markup.
describe('the list of the ⋯ menu', () => {
  test('it is a menu named by its button, with the actions in order, Delete last', () => {
    const html = renderToStaticMarkup(
      <MenuList
        label="More actions for Main engine"
        items={[
          { label: 'Delete equipment', danger: true, onSelect: () => {} },
          { label: 'Report', href: '/s/my-space/equipments/3/report' },
          { label: 'Export tasks', onSelect: () => {} },
        ]}
        onClose={() => {}}
      />,
    )
    expect(html).toContain('role="menu"')
    expect(html).toContain('aria-label="More actions for Main engine"')
    const report = html.indexOf('Report')
    const export_ = html.indexOf('Export tasks')
    const del = html.indexOf('Delete equipment')
    expect(report).toBeGreaterThan(-1)
    expect(report).toBeLessThan(export_)
    expect(export_).toBeLessThan(del)
  })

  test('a link item is a link, an action item is a button', () => {
    const html = renderToStaticMarkup(
      <MenuList
        label="More actions"
        items={[
          { label: 'Report', href: '/s/my-space/equipments/3/report' },
          { label: 'Export tasks', onSelect: () => {} },
        ]}
        onClose={() => {}}
      />,
    )
    expect(html).toMatch(/<a class="menu__item" role="menuitem" href="\/s\/my-space\/equipments\/3\/report">Report<\/a>/)
    expect(html).toMatch(/<button type="button" class="menu__item" role="menuitem">Export tasks<\/button>/)
  })

  test('the delete is not red: red waits for the confirm dialog', () => {
    const html = renderToStaticMarkup(
      <MenuList label="More actions" items={[{ label: 'Delete', danger: true, onSelect: () => {} }]} onClose={() => {}} />,
    )
    expect(html).not.toContain('menu__item--danger')
    expect(html).not.toContain('button--danger')
  })
})
