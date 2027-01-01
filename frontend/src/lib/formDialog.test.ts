// The form of the new look (doc/gui/design.md, "Common parts"): a dialog on
// a computer, a full-screen sheet on a phone, with Save always in view.
// Closing it with changes asks first: "Leave without saving?".
import { describe, expect, test } from 'vitest'
import { isDirty, leaveWithoutSavingText } from './formDialog'

describe('the rules of the form dialog', () => {
  test('the question is the one of the spec', () => {
    expect(leaveWithoutSavingText()).toBe('Leave without saving?')
  })

  test('the same values in another object are not dirty', () => {
    expect(isDirty({ name: 'Oil', every: 12 }, { name: 'Oil', every: 12 })).toBe(false)
    expect(isDirty({ a: { b: [1, 2] } }, { a: { b: [1, 2] } })).toBe(false)
    expect(isDirty({ h: null }, { h: null })).toBe(false)
  })

  test('a changed field is dirty', () => {
    expect(isDirty({ name: 'Oil' }, { name: 'Fuel' })).toBe(true)
    expect(isDirty({ a: { b: [1, 2] } }, { a: { b: [1, 3] } })).toBe(true)
    expect(isDirty({ h: null }, { h: 5 })).toBe(true)
  })

  test('an added or removed key is dirty', () => {
    expect(isDirty({ a: 1 }, { a: 1, b: 2 })).toBe(true)
    expect(isDirty({ a: 1, b: 2 }, { a: 1 })).toBe(true)
  })

  test('a field filled and then emptied is not dirty', () => {
    expect(isDirty({ lastDone: {} }, { lastDone: { 3: '' } })).toBe(false)
    expect(isDirty({ readings: { 3: '' } }, { readings: {} })).toBe(false)
  })

  test('a field emptied of the value it opened with is dirty', () => {
    expect(isDirty({ name: 'Oil' }, { name: '' })).toBe(true)
    expect(isDirty({ readings: { 3: '150' } }, { readings: {} })).toBe(true)
  })

  test('only an empty text counts as no field: a cleared reading is null, and dirty', () => {
    expect(isDirty({ hours: {} }, { hours: { 3: null } })).toBe(true)
  })
})
