import { describe, expect, it } from 'vitest'
import type { CalendarDate } from '@/lib/calendar-date'
import { initialDetailsValues } from '@/lib/logWorkStep2'
import { logWorkUnsaved } from '@/lib/logWorkLeave'
import type { LogWorkDraft } from '@/lib/logWorkLeave'

// The rule of leaving the Log work page (doc/gui/interventions.md, "Saving":
// "Leaving with something filled in asks first").

const NOW: CalendarDate = '2026-06-24'

function draft(fields: Partial<LogWorkDraft> = {}): LogWorkDraft {
  return {
    ticked: new Set(),
    oneOffText: '',
    filter: '',
    photoCount: 0,
    details: initialDetailsValues(NOW),
    ...fields,
  }
}

describe('logWorkUnsaved: whether leaving drops something filled in', () => {
  it('is false when nothing was touched', () => {
    expect(logWorkUnsaved(draft(), draft())).toBe(false)
  })

  it('is true when a tick was made or undone since the page opened, and false when it came back', () => {
    expect(logWorkUnsaved(draft(), draft({ ticked: new Set([1]) }))).toBe(true)
    expect(logWorkUnsaved(draft({ ticked: new Set([1]) }), draft())).toBe(true)
    expect(logWorkUnsaved(draft({ ticked: new Set([1]) }), draft({ ticked: new Set([1]) }))).toBe(false)
    expect(logWorkUnsaved(draft({ ticked: new Set([1, 2]) }), draft({ ticked: new Set([1]) }))).toBe(true)
  })

  it('is true when a one-off repair was typed, and false for blank text', () => {
    expect(logWorkUnsaved(draft(), draft({ oneOffText: 'Fixed the bilge pump' }))).toBe(true)
    expect(logWorkUnsaved(draft(), draft({ oneOffText: '   ' }))).toBe(false)
    expect(logWorkUnsaved(draft({ oneOffText: 'Fixed the bilge pump' }), draft({ oneOffText: 'Fixed the bilge pump' }))).toBe(false)
  })

  it('is true when the filter was entered or changed, and false when it came back to its first value', () => {
    expect(logWorkUnsaved(draft(), draft({ filter: 'oil' }))).toBe(true)
    expect(logWorkUnsaved(draft({ filter: 'oil' }), draft({ filter: 'oil' }))).toBe(false)
    expect(logWorkUnsaved(draft({ filter: 'oil' }), draft())).toBe(true)
  })

  it('is true when a photo was picked', () => {
    expect(logWorkUnsaved(draft(), draft({ photoCount: 1 }))).toBe(true)
    expect(logWorkUnsaved(draft({ photoCount: 1 }), draft({ photoCount: 1 }))).toBe(false)
  })

  it('is true when a detail changed from the values step 2 opened with', () => {
    const initial = draft()
    expect(logWorkUnsaved(initial, draft({ details: { ...initial.details, place: 'Marina' } }))).toBe(true)
    expect(logWorkUnsaved(initial, draft({ details: { ...initial.details, hours: { 10: 600 } } }))).toBe(true)
    expect(logWorkUnsaved(initial, draft({ details: { ...initial.details, comment: 'note' } }))).toBe(true)
    expect(logWorkUnsaved(initial, draft({ details: { ...initial.details, date: '2026-06-23' } }))).toBe(true)
    expect(logWorkUnsaved(initial, draft())).toBe(false)
  })
})
