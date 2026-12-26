import { describe, expect, it } from 'vitest'
import { moveItem, moveItemBefore } from '@/lib/reorder'

// A list the user puts in order: the tasks of the report, by their ids
// (doc/gui/report.md, "Task selection and order"), and an equipment's photos,
// by their stored names (doc/gui/photos.md, "Order of the photos").
describe('moveItem', () => {
  it('moves an item one place up or down', () => {
    expect(moveItem([1, 2, 3], 2, -1)).toEqual([2, 1, 3])
    expect(moveItem([1, 2, 3], 2, 1)).toEqual([1, 3, 2])
    expect(moveItem(['a.png', 'b.png'], 'b.png', -1)).toEqual(['b.png', 'a.png'])
  })

  it('does nothing at the ends', () => {
    expect(moveItem([1, 2, 3], 1, -1)).toEqual([1, 2, 3])
    expect(moveItem([1, 2, 3], 3, 1)).toEqual([1, 2, 3])
  })

  it('does nothing for an item that is not in the list, and leaves the list given unchanged', () => {
    const order = [1, 2, 3]

    expect(moveItem(order, 9, 1)).toEqual([1, 2, 3])
    moveItem(order, 1, 1)
    expect(order).toEqual([1, 2, 3])
  })
})

describe('moveItemBefore', () => {
  it('inserts an item before another', () => {
    expect(moveItemBefore([1, 2, 3, 4], 4, 2)).toEqual([1, 4, 2, 3])
    expect(moveItemBefore([1, 2, 3, 4], 1, 3)).toEqual([2, 1, 3, 4])
  })

  it('moves an item to the end with null', () => {
    expect(moveItemBefore([1, 2, 3], 1, null)).toEqual([2, 3, 1])
  })

  it('does nothing when the item is dropped on itself or on its next one, or is unknown', () => {
    expect(moveItemBefore([1, 2, 3], 2, 2)).toEqual([1, 2, 3])
    expect(moveItemBefore([1, 2, 3], 2, 3)).toEqual([1, 2, 3])
    expect(moveItemBefore([1, 2, 3], 3, null)).toEqual([1, 2, 3])
    expect(moveItemBefore([1, 2, 3], 9, 1)).toEqual([1, 2, 3])
    expect(moveItemBefore([1, 2, 3], 1, 9)).toEqual([1, 2, 3])
  })
})
