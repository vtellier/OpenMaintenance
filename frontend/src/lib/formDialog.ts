import { i18n } from '@lingui/core'

// The form of the new look (doc/gui/design.md, "Common parts"): a dialog on
// a computer, a full-screen sheet on a phone, with Save always in view.
// Closing it with changes asks first.

/** The question a form asks before closing with changes. */
export function leaveWithoutSavingText(): string {
  return i18n._('Leave without saving?')
}

/**
 * Whether a form's values have changed since it opened: closing then asks
 * first. A deep comparison of plain form values (strings, numbers,
 * booleans, null, arrays and plain objects), where an empty text and no key at
 * all are the same: a field kept by id (Give the missing dates) has no key
 * until it is filled, and keeps '' once emptied.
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
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].every(key => sameValue(fieldOf(a, key), fieldOf(b, key)))
}

function fieldOf(values: object, key: string): unknown {
  return key in values ? (values as Record<string, unknown>)[key] : ''
}
