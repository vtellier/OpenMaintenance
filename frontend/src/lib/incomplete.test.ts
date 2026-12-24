import { describe, expect, it } from 'vitest'
import { fillIns, hasNoReading, isIncomplete, lacksCommissioningDate, lacksReading, missingText } from '@/lib/incomplete'

// Issue #103 (doc/data-model.md, "Incomplete").

describe('missingText', () => {
  it('names each missing value, in the order of the API', () => {
    expect(missingText({ missing: ['date_baseline', 'hours_reading'] })).toBe('never done, no commissioning date · no hour meter reading')
    expect(missingText({ missing: ['expiry_date'] })).toBe('no expiry date')
    expect(missingText({})).toBe('')
  })
})

describe('isIncomplete', () => {
  it('is for an equipment that lacks its reading, or has an incomplete task', () => {
    expect(isIncomplete({ missing: ['hours_reading'] }, [])).toBe(true)
    expect(isIncomplete({}, [{ dueStatus: 'overdue' }, { dueStatus: 'incomplete' }])).toBe(true)
    expect(isIncomplete({}, [{ dueStatus: 'overdue' }, { dueStatus: 'ok' }])).toBe(false)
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

describe('fillIns', () => {
  it('gives one way to fill each missing value, none for a task that lacks nothing', () => {
    expect(fillIns({ missing: ['date_baseline', 'hours_reading'] }).map(f => f.label)).toEqual(['Set commissioning date', 'Enter reading'])
    expect(fillIns({ missing: ['expiry_date'] }).map(f => f.label)).toEqual(['Set expiry date'])
    expect(fillIns({})).toEqual([])
  })
})
