import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { Message } from './Message'

// doc/gui/design.md, "Common parts": the message sits at the bottom, for 7
// seconds, with Undo when there is one, and is announced to screen readers.
// The countdown itself is pinned in lib/message.test.ts; this pins the markup.
describe('the message of the new look', () => {
  // A status region that appears with its text already in it is not announced:
  // it is there before the text.
  test('without a text it is an empty status region, with no box', () => {
    expect(renderToStaticMarkup(<Message text={null} onExpire={() => {}} />)).toBe('<div role="status"></div>')
  })

  test('it is a status, announced to screen readers, with the text', () => {
    const html = renderToStaticMarkup(<Message text="Set aside." onExpire={() => {}} />)
    expect(html).toContain('role="status"')
    expect(html).toContain('Set aside.')
    expect(html).toContain('class="message"')
  })

  test('it has an Undo button only when there is an undo', () => {
    const withUndo = renderToStaticMarkup(<Message text="Set aside." onUndo={() => {}} onExpire={() => {}} />)
    expect(withUndo).toContain('Undo')
    expect(withUndo).toContain('class="message__undo"')
    const without = renderToStaticMarkup(<Message text="Saved." onExpire={() => {}} />)
    expect(without).not.toContain('Undo')
  })
})
