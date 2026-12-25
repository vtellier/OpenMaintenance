import { describe, expect, it } from 'vitest'
import { hasNoReading, lacksCommissioningDate, lacksReading, missingText } from '@/lib/incomplete'

// Issue #103 (doc/data-model.md, "Incomplete").

describe('missingText', () => {
  it('names each missing value, in the order of the API', () => {
    expect(missingText({ missing: ['date_baseline', 'hours_reading'] })).toBe('never done, no in-service date · no hour meter reading')
    expect(missingText({ missing: ['expiry_date'] })).toBe('no expiry date')
    expect(missingText({})).toBe('')
  })
})

describe('the reading', () => {
  it('0 is a reading', () => {
    expect(hasNoReading({ tracksHours: true, hours: 0 })).toBe(false)
    expect(hasNoReading({ tracksHours: true })).toBe(true)
    expect(hasNoReading({ tracksHours: false })).toBe(false)
  })

  it('is lacking only when the API says so: a decommissioned equipment lacks nothing', () => {
    expect(lacksReading({ missing: ['hours_reading'] })).toBe(true)
    expect(lacksReading({})).toBe(false)
  })
})

describe('lacksCommissioningDate', () => {
  it('is when a task has no date baseline', () => {
    expect(lacksCommissioningDate([{ missing: ['hours_reading'] }, { missing: ['date_baseline'] }])).toBe(true)
    expect(lacksCommissioningDate([{ missing: ['hours_reading'] }, {}])).toBe(false)
  })
})
