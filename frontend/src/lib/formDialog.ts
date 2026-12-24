// The form of the new look (doc/gui/design.md, "Common parts"): a dialog on
// a computer, a full-screen sheet on a phone, with Save always in view.
// Closing it with changes asks first.

/** The question a form asks before closing with changes. */
export const LEAVE_WITHOUT_SAVING = 'Leave without saving?'

/**
 * Whether a form's values have changed since it opened: closing then asks
 * first. A deep comparison of plain form values (strings, numbers,
 * booleans, null, arrays and plain objects).
 */
export function isDirty(initial: unknown, current: unknown): boolean {
  return !sameValue(initial, current)
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a === null || b === null) return false
  if (typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((value, i) => sameValue(value, b[i]))
  }
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  return keysA.every(key =>
    sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  )
}
