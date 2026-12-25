import { describe, expect, it } from 'vitest'
import { keepOnlyFailed } from '@/lib/keepOnlyFailed'

// The values of a form kept to what a refused save left (the forms that save
// each field on its own — Give the missing dates, Read the hour meters): what
// saved is cleared, so a second Save does not save it again.

describe('keepOnlyFailed', () => {
  it('keeps, per field, only the entries whose id a failure names', () => {
    const form = {
      lastDone: { 1: '2026-01-01', 2: '2026-02-02' },
      atHours: { 1: '100', 2: '' },
      meterNow: { 1: '100', 3: '300' },
    }
    const kept = keepOnlyFailed(form, {
      lastDone: new Set([2]),
      atHours: new Set([2]),
      meterNow: new Set([3]),
    })
    expect(kept).toEqual({ lastDone: { 2: '2026-02-02' }, atHours: { 2: '' }, meterNow: { 3: '300' } })
  })

  it('clears a field whole when no id failed in it', () => {
    const form = { readings: { 1: '100', 2: '50' } }
    expect(keepOnlyFailed(form, { readings: new Set<number>() })).toEqual({ readings: {} })
  })

  it('keeps a field whole when the failures name no field of it', () => {
    const form = { readings: { 1: '100', 2: '50' }, note: { 1: 'x' } }
    expect(keepOnlyFailed(form, { readings: new Set([1]) })).toEqual({ readings: { 1: '100' }, note: { 1: 'x' } })
  })

  it('leaves the form it is given unchanged', () => {
    const form = { readings: { 1: '100', 2: '50' } }
    keepOnlyFailed(form, { readings: new Set([1]) })
    expect(form).toEqual({ readings: { 1: '100', 2: '50' } })
  })
})
