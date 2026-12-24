import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { useEscapeToClose } from '@/hooks/useEscapeToClose'
import { ConfirmDialog } from './ConfirmDialog'

// A server render runs no effect: the Escape wiring is read from the hook's call.
vi.mock('@/hooks/useEscapeToClose', () => ({ useEscapeToClose: vi.fn() }))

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

  test('a failed delete shows its reason in the dialog (#320)', () => {
    const html = renderToStaticMarkup(
      <ConfirmDialog title="Delete photo" text="This can't be undone." error="Failed to delete photo" onKeep={() => {}} onDelete={() => {}} />,
    )
    expect(html).toContain('flash flash--error')
    expect(html).toContain('Failed to delete photo')
    // In the dialog, before its actions, not behind it.
    expect(html.indexOf('Failed to delete photo')).toBeLessThan(html.indexOf('dialog__actions'))
  })

  test('what goes away can show between the text and the actions (#320)', () => {
    const html = renderToStaticMarkup(
      <ConfirmDialog title="Delete photo" text="This can't be undone." onKeep={() => {}} onDelete={() => {}}>
        <img className="photo-confirm__preview" src="/api/x.png" alt="deck.png" />
      </ConfirmDialog>,
    )
    expect(html).toContain('photo-confirm__preview')
    expect(html.indexOf('photo-confirm__preview')).toBeLessThan(html.indexOf('dialog__actions'))
  })

  test('the overlay takes an extra class, to stack over the photo viewer (#320)', () => {
    const html = renderToStaticMarkup(
      <ConfirmDialog title="Delete photo" text="This can't be undone." overlayClassName="photo-confirm" onKeep={() => {}} onDelete={() => {}} />,
    )
    expect(html).toContain('class="dialog-overlay photo-confirm"')
  })

  describe('Escape', () => {
    beforeEach(() => vi.mocked(useEscapeToClose).mockClear())
    const render = (busy: boolean) => renderToStaticMarkup(
      <ConfirmDialog title="Delete this task?" text="This cannot be undone." busy={busy} onKeep={() => {}} onDelete={() => {}} />,
    )

    test('keeps the thing', () => {
      render(false)
      expect(vi.mocked(useEscapeToClose).mock.lastCall?.[0]).toBe(true)
    })

    test('does not close a confirm whose delete is running', () => {
      render(true)
      expect(vi.mocked(useEscapeToClose).mock.lastCall?.[0]).toBe(false)
    })
  })
})
