// The ⋯ menu of the new look (doc/gui/design.md, "Common parts"): the rarer
// actions, Delete last. Red means late and nothing else, so the delete is
// not red in the menu — red waits for the dialog that confirms it
// (principle 4).

export interface MenuItem {
  label: string
  /** A link item opens an address... */
  href?: string
  /** ...as a download under this file name, when given. */
  download?: string
  /** ...an action item calls onSelect. */
  onSelect?: () => void
  /** The delete: it comes last. */
  danger?: boolean
}

/**
 * The items of a ⋯ menu in their display order: the delete (or deletes)
 * last, the order of the other actions kept. The list given is not mutated.
 */
export function orderMenuItems(items: ReadonlyArray<MenuItem>): MenuItem[] {
  return [...items.filter(i => !i.danger), ...items.filter(i => i.danger)]
}
