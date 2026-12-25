import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { PageLoading } from './PageLoading'

// doc/gui/design.md, "Layout": while a page loads, its title and grey
// shapes of its content show, never a blank page.
describe('the loading state of the new look', () => {
  const html = renderToStaticMarkup(<PageLoading title="Equipment" />)

  test('the page title shows while the content loads', () => {
    expect(html).toMatch(/<h1 class="page-loading__title">Equipment<\/h1>/)
  })

  test('grey shapes of the content show, hidden from screen readers', () => {
    expect(html).toContain('class="skeleton page-loading__shape"')
    expect(html).toContain('aria-hidden="true"')
  })

  test('the region announces itself as busy', () => {
    expect(html).toContain('aria-busy="true"')
  })

  test('the number of shapes is the one asked for', () => {
    const five = renderToStaticMarkup(<PageLoading title="Equipment" shapes={5} />)
    expect(five.match(/class="skeleton page-loading__shape"/g)).toHaveLength(5)
  })
})
