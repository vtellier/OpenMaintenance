import { afterEach, describe, expect, it, vi } from 'vitest'
import { dueIndicator, lastDoneText, photoCountText, triggerText } from '@/lib/taskRow'

// A task row on an equipment's Tasks tab (doc/gui/tasks.md, "Content").

afterEach(() => {
  vi.useRealTimers()
})

describe('triggerText', () => {
  it('reads both intervals with one "Every"', () => {
    expect(triggerText({ kind: 'interval', hoursInterval: 100, monthsInterval: 6 })).toBe('Every 100 h or 6 months')
  })

  it('reads an hours interval alone', () => {
    expect(triggerText({ kind: 'interval', hoursInterval: 250 })).toBe('Every 250 h')
  })

  it('reads a months interval alone', () => {
    expect(triggerText({ kind: 'interval', monthsInterval: 24 })).toBe('Every 24 months')
    expect(triggerText({ kind: 'interval', monthsInterval: 1 })).toBe('Every 1 month')
  })

  it('reads a task of no known kind as an interval task', () => {
    expect(triggerText({ hoursInterval: 50, monthsInterval: 12 })).toBe('Every 50 h or 12 months')
  })

  it('reads an expiry task as "Replace before its expiry date", whatever intervals it holds', () => {
    expect(triggerText({ kind: 'expiry', monthsInterval: 6 })).toBe('Replace before its expiry date')
  })

  it('is empty for an interval task with no interval', () => {
    expect(triggerText({ kind: 'interval', hoursInterval: 0 })).toBe('')
  })
})

describe('dueIndicator', () => {
  it('an overdue task is red, with its timing text', () => {
    expect(dueIndicator({ dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -32 }))
      .toEqual({ className: 'due-indicator due-indicator--overdue', text: '32 h over' })
  })

  it('a task due soon is amber, with its timing text', () => {
    expect(dueIndicator({ dueStatus: 'due_soon', dueTrigger: 'expiry', dueInDays: 12 }))
      .toEqual({ className: 'due-indicator due-indicator--due-soon', text: 'Due soon — Expires in 12 days' })
  })

  it('an OK task reads "OK" alone', () => {
    expect(dueIndicator({ dueStatus: 'ok', dueTrigger: 'months', dueInDays: 90 }))
      .toEqual({ className: 'due-indicator due-indicator--ok', text: 'OK' })
  })

  it('shows none for a task with no due status (a decommissioned equipment)', () => {
    expect(dueIndicator({})).toBeNull()
    expect(dueIndicator({ dueStatus: undefined, dueTrigger: 'months', dueInDays: -3 })).toBeNull()
  })
})

describe('lastDoneText', () => {
  // Noon on 22 June 2026, local time: the same day in every timezone.
  const NOW = new Date(2026, 5, 22, 12)

  it('reads the date and the reading of the last intervention', () => {
    vi.useFakeTimers({ now: NOW })
    expect(lastDoneText({ date: '2026-03-27', hoursAt: 380 })).toBe('27 Mar • 380 h')
  })

  it('reads the date alone when the intervention has no reading', () => {
    vi.useFakeTimers({ now: NOW })
    expect(lastDoneText({ date: '2026-03-27' })).toBe('27 Mar')
    expect(lastDoneText({ date: '2026-03-27', hoursAt: null })).toBe('27 Mar')
  })

  it('keeps a reading of 0', () => {
    vi.useFakeTimers({ now: NOW })
    expect(lastDoneText({ date: '2026-03-27', hoursAt: 0 })).toBe('27 Mar • 0 h')
  })

  it('keeps the year of a date of another year', () => {
    vi.useFakeTimers({ now: NOW })
    expect(lastDoneText({ date: '2025-03-27' })).toBe('27 Mar 2025')
  })

  it('reads "never" when the task was never done', () => {
    expect(lastDoneText(null)).toBe('never')
  })
})

describe('photoCountText', () => {
  it('says nothing for a task with no photo', () => {
    expect(photoCountText(0)).toBeNull()
    expect(photoCountText(undefined)).toBeNull()
  })

  it('reads "📷 1 photo" for one photo', () => {
    expect(photoCountText(1)).toBe('📷 1 photo')
  })

  it('reads "📷 2 photos" for several', () => {
    expect(photoCountText(2)).toBe('📷 2 photos')
  })
})
