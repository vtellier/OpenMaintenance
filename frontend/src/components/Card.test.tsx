import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { Card } from './Card'

// doc/gui/design.md, "Common parts": a card has a picture on top, a title
// and one line.
describe('the card of the new look', () => {
  const html = renderToStaticMarkup(
    <Card
      href="/s/my-space/equipments/3"
      picture={<img src="/api/files/9" alt="Main engine" />}
      title="Main engine"
      line="2 overdue"
    >
      <a className="button button--main" href="/s/my-space/log">Log work</a>
    </Card>,
  )

  test('the picture is on top, then the title and its one line, all in the link', () => {
    expect(html).toContain('class="card"')
    expect(html).toContain('class="card__link"')
    expect(html).toContain('href="/s/my-space/equipments/3"')
    expect(html.indexOf('card__picture')).toBeLessThan(html.indexOf('card__title'))
    expect(html.indexOf('card__title')).toBeLessThan(html.indexOf('card__line'))
    expect(html).toContain('Main engine')
    expect(html).toContain('2 overdue')
    expect(html).toContain('alt="Main engine"')
  })

  test('the title is a heading', () => {
    expect(html).toMatch(/<h3 class="card__title">Main engine<\/h3>/)
  })

  test('the actions sit under the link, outside it', () => {
    expect(html).toContain('class="card__actions"')
    expect(html.indexOf('card__actions')).toBeGreaterThan(html.indexOf('</a>'))
    expect(html).toContain('Log work')
  })

  test('a card without actions renders none', () => {
    const without = renderToStaticMarkup(
      <Card href="/s/my-space/equipments/3" picture={<span>⚙️</span>} title="Main engine" line="Nothing late" />,
    )
    expect(without).not.toContain('card__actions')
  })

  test('a dimmed card carries its modifier class (doc/gui/equipments.md, "Card")', () => {
    const html = renderToStaticMarkup(
      <Card href="/s/my-space/equipments/3" picture={<span>⚓</span>} title="Old dinghy" line="Out of service since 3 Mar 2024" dimmed />,
    )
    expect(html).toContain('class="card card--dimmed"')
  })
})
