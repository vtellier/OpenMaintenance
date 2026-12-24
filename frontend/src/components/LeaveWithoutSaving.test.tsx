import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { LeaveWithoutSaving } from './LeaveWithoutSaving'

// doc/gui/design.md, "Common parts": closing a form with changes asks
// first: "Leave without saving?".
describe('the leave-without-saving question', () => {
  const html = renderToStaticMarkup(<LeaveWithoutSaving onLeave={() => {}} onKeep={() => {}} />)

  test('it asks the question of the spec, as an alertdialog', () => {
    expect(html).toContain('Leave without saving?')
    expect(html).toContain('role="alertdialog"')
    expect(html).toContain('aria-modal="true"')
  })

  test('Leave discards the changes, Keep editing is focused', () => {
    expect(html).toMatch(/class="button button--danger"[^>]*>Leave</)
    expect(html).toMatch(/class="button button--secondary" autofocus="">Keep editing</)
  })
})
