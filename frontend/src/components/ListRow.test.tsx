import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { ListRow } from './ListRow'

// doc/gui/design.md, "Common parts": a list row has a picture or icon, a
// title, one line under it and a value on the right; the whole row is the
// link.
describe('the list row of the new look', () => {
  const html = renderToStaticMarkup(
    <ListRow
      href="/s/my-space/tasks/7"
      thumbnail={<span role="img" aria-label="Main engine">⚙️</span>}
      title="Engine oil and filter change"
      subtitle="Main engine"
      value="15 days late"
    />,
  )

  test('the whole row is one link to the thing it opens', () => {
    expect(html).toMatch(/^<a class="list-row" href="\/s\/my-space\/tasks\/7">/)
    expect(html.match(/<a /g)).toHaveLength(1)
  })

  test('it shows the picture, the title, the line under it and the value on the right', () => {
    expect(html).toContain('class="list-row__thumb"')
    expect(html).toContain('⚙️')
    expect(html).toContain('class="list-row__title"')
    expect(html).toContain('Engine oil and filter change')
    expect(html).toContain('class="list-row__subtitle"')
    expect(html).toContain('Main engine')
    expect(html).toContain('class="list-row__value"')
    expect(html).toContain('15 days late')
    // In this order: picture, then title and its line, then the value.
    expect(html.indexOf('list-row__thumb')).toBeLessThan(html.indexOf('list-row__title'))
    expect(html.indexOf('list-row__title')).toBeLessThan(html.indexOf('list-row__subtitle'))
    expect(html.indexOf('list-row__subtitle')).toBeLessThan(html.indexOf('list-row__value'))
  })

  test('the value is left out when there is none', () => {
    const without = renderToStaticMarkup(
      <ListRow href="/s/my-space/tasks/7" thumbnail={<span>⚙️</span>} title="Task" subtitle="Equipment" />,
    )
    expect(without).not.toContain('list-row__value')
  })
})
