// The ⋯ menu of the new look (doc/gui/design.md, "Common parts"): the rarer
// actions, Delete last. Red means late and nothing else, so the delete is
// not red here — red waits for the dialog that confirms it (principle 4).
import { describe, expect, test } from 'vitest'
import { orderMenuItems, type MenuItem } from './menuItems'

const item = (label: string, danger = false): MenuItem => ({ label, danger, onSelect: () => {} })

describe('the items of the ⋯ menu', () => {
  test('the delete comes last, whatever order it was given in', () => {
    const ordered = orderMenuItems([item('Delete', true), item('Report'), item('Export')])
    expect(ordered.map(i => i.label)).toEqual(['Report', 'Export', 'Delete'])
  })

  test('the order of the other actions is kept', () => {
    const ordered = orderMenuItems([item('Export'), item('Report'), item('Delete', true), item('Share')])
    expect(ordered.map(i => i.label)).toEqual(['Export', 'Report', 'Share', 'Delete'])
  })

  test('two deletes keep their relative order, last', () => {
    const ordered = orderMenuItems([item('Delete a', true), item('Report'), item('Delete b', true)])
    expect(ordered.map(i => i.label)).toEqual(['Report', 'Delete a', 'Delete b'])
  })

  test('a menu without a delete is unchanged', () => {
    const ordered = orderMenuItems([item('Report'), item('Export')])
    expect(ordered.map(i => i.label)).toEqual(['Report', 'Export'])
  })

  test('the list it is given is not mutated', () => {
    const items = [item('Delete', true), item('Report')]
    orderMenuItems(items)
    expect(items.map(i => i.label)).toEqual(['Delete', 'Report'])
  })
})
