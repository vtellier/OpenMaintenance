// A dialog keeps the keyboard inside it (doc/gui/design.md, "Accessibility"):
// where Tab goes from its controls.

/**
 * The control Tab moves the focus to, by its index among the dialog's
 * `count` controls, `current` being the focused one (-1: none of them).
 * -1: the dialog itself, which has no control. null: the browser's own step,
 * which stays inside.
 */
export function tabTarget(count: number, current: number, backwards: boolean): number | null {
  if (count === 0) return -1
  if (current < 0) return backwards ? count - 1 : 0
  if (backwards) return current === 0 ? count - 1 : null
  return current === count - 1 ? 0 : null
}
