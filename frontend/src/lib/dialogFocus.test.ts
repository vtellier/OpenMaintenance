import { describe, expect, it } from 'vitest'
import { tabTarget } from '@/lib/dialogFocus'

// doc/gui/design.md, "Accessibility": a dialog takes the focus and keeps the
// keyboard inside it, so Tab goes round its controls.
describe('tabTarget', () => {
  it('goes from the last control to the first, and back', () => {
    expect(tabTarget(3, 2, false)).toBe(0)
    expect(tabTarget(3, 0, true)).toBe(2)
  })

  it('leaves the steps inside the dialog to the browser', () => {
    expect(tabTarget(3, 0, false)).toBeNull()
    expect(tabTarget(3, 1, false)).toBeNull()
    expect(tabTarget(3, 1, true)).toBeNull()
    expect(tabTarget(3, 2, true)).toBeNull()
  })

  it('enters the dialog from its panel or from outside', () => {
    expect(tabTarget(3, -1, false)).toBe(0)
    expect(tabTarget(3, -1, true)).toBe(2)
  })

  // A busy confirm: both buttons are disabled.
  it('holds the focus on the dialog when it has no control', () => {
    expect(tabTarget(0, -1, false)).toBe(-1)
    expect(tabTarget(0, -1, true)).toBe(-1)
  })
})
