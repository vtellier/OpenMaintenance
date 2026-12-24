import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { LoadFailed } from './LoadFailed'

// doc/gui/design.md, "Layout": a load that fails says so in place, with
// Try again.
describe('the failed state of the new look', () => {
  const html = renderToStaticMarkup(<LoadFailed message="Could not load your equipments." onRetry={() => {}} />)

  test('it says what failed, in place, and announces it', () => {
    expect(html).toContain('class="load-failed"')
    expect(html).toContain('role="alert"')
    expect(html).toContain('Could not load your equipments.')
  })

  test('it offers Try again', () => {
    expect(html).toMatch(/<button type="button" class="button button--secondary"[^>]*>Try again<\/button>/)
  })
})
