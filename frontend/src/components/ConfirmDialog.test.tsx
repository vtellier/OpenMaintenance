import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { ConfirmDialog } from './ConfirmDialog'

// doc/gui/design.md, "Common parts": the confirm says what goes away and
// that it cannot be undone. Delete in red — the only place a delete button
// is red (principle 4) — and Keep it focused.
describe('the confirm of the new look', () => {
  const html = renderToStaticMarkup(
    <ConfirmDialog
      title="Delete this task?"
      text="Its logged jobs and all photos go with it. This cannot be undone."
      onKeep={() => {}}
      onDelete={() => {}}
    />,
  )

  test('it is a dialog named by its question, and says what goes away', () => {
    expect(html).toContain('role="dialog"')
    expect(html).toContain('aria-modal="true"')
    expect(html).toContain('aria-label="Delete this task?"')
    expect(html).toContain('class="dialog__title"')
    expect(html).toContain('This cannot be undone.')
  })

  test('Delete is red, and Keep it is the focused button', () => {
    expect(html).toMatch(/<button type="button" class="button button--danger"[^>]*>Delete<\/button>/)
    expect(html).toMatch(/<button type="button" class="button button--secondary" autofocus="">Keep it<\/button>/)
  })

  test('both buttons wait while the delete runs', () => {
    const busy = renderToStaticMarkup(
      <ConfirmDialog title="Delete this task?" text="This cannot be undone." busy onKeep={() => {}} onDelete={() => {}} />,
    )
    expect(busy).toMatch(/class="button button--danger" disabled="">Delete</)
    expect(busy).toMatch(/class="button button--secondary" disabled="" autofocus="">Keep it</)
  })
})
