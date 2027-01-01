import { describe, expect, it } from 'vitest'
import { atHours, timingText } from '@/lib/timingText'

// The timing texts of a task (doc/gui/dashboard.md, "Timing text"): one test
// per row of the tables, the short text of the lists and the long text of the
// task page, made from the due fields the API computes.
//
// Noon on 24 December 2026, local time: the same day in every timezone, so
// "Dec 9" is this year's and "Jan 15" is 22 days ahead, within the 120 days
// that leave the year out. With en-US locale (default), dates use month-day format.
const now = new Date(2026, 11, 24, 12)

describe('timingText, overdue', () => {
  it('months, below 0: "15 days late", and on the task page when it was due', () => {
    expect(timingText({ dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -15, nextDueDate: '2026-12-09' }, { now }))
      .toEqual({ color: 'late', short: '15 days late', long: '15 days late. It was due on Dec 9.' })
  })

  it('months, one day: "1 day late"', () => {
    expect(timingText({ dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -1, nextDueDate: '2026-12-23' }, { now })?.short)
      .toBe('1 day late')
  })

  it('months, 0: "Due today"', () => {
    expect(timingText({ dueStatus: 'overdue', dueTrigger: 'months', dueInDays: 0, nextDueDate: '2026-12-24' }, { now }))
      .toEqual({ color: 'late', short: 'Due today', long: 'Due today.' })
  })

  it('hours, rounds below 0: "32 h over", and on the task page at how many hours', () => {
    expect(timingText({ dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -32, nextDueHours: 480 }, { now }))
      .toEqual({ color: 'late', short: '32\u00a0h over', long: '32\u00a0h over. It was due at 480\u00a0h.' })
  })

  it('hours are rounded to the nearest whole hour', () => {
    expect(timingText({ dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -32.4, nextDueHours: 480 }, { now })?.short)
      .toBe('32\u00a0h over')
  })

  it('hours, rounds to 0: "Due now", and on the task page at how many hours', () => {
    expect(timingText({ dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -0.4, nextDueHours: 480 }, { now }))
      .toEqual({ color: 'late', short: 'Due now', long: 'Due now, at 480\u00a0h.' })
  })

  it('expiry, below 0: "Expired 3 days ago", and on the task page on which date', () => {
    expect(timingText({ dueStatus: 'overdue', dueTrigger: 'expiry', dueInDays: -3, nextDueDate: '2026-12-21' }, { now }))
      .toEqual({ color: 'late', short: 'Expired 3 days ago', long: 'Expired 3 days ago, on Dec 21.' })
  })

  it('expiry, 0: "Expires today"', () => {
    expect(timingText({ dueStatus: 'overdue', dueTrigger: 'expiry', dueInDays: 0, nextDueDate: '2026-12-24' }, { now }))
      .toEqual({ color: 'late', short: 'Expires today', long: 'Expires today.' })
  })

  it('says "total" on the hours of an equipment with an hour-meter replacement', () => {
    expect(timingText({ dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -32, nextDueHours: 3000 }, { now, totalHours: true })?.long)
      .toBe('32\u00a0h over. It was due at 3,000\u00a0h total.')
    expect(timingText({ dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -0.4, nextDueHours: 3000 }, { now, totalHours: true })?.long)
      .toBe('Due now, at 3,000\u00a0h total.')
  })
})

describe('timingText, incomplete', () => {
  it('reads "May be overdue" whatever drives it, and names what it lacks on the task page', () => {
    expect(timingText({ dueStatus: 'incomplete', dueTrigger: 'months', missing: ['date_baseline'] }, { now }))
      .toEqual({
        color: 'warning',
        short: 'May be overdue',
        long: "It may be overdue: the app doesn't know when it was last done.",
      })
  })

  it('names a missing expiry date', () => {
    expect(timingText({ dueStatus: 'incomplete', dueTrigger: 'expiry', missing: ['expiry_date'] }, { now })?.long)
      .toBe("It may have expired: the app doesn't know its expiry date.")
  })

  it('names a missing hour meter reading', () => {
    expect(timingText({ dueStatus: 'incomplete', dueTrigger: 'hours', missing: ['hours_reading'] }, { now })?.long)
      .toBe("It may be overdue: the app doesn't know the hour meter's reading.")
  })

  it('names two missing values, one sentence after the other, in the API\'s order', () => {
    expect(timingText({ dueStatus: 'incomplete', missing: ['expiry_date', 'hours_reading'] }, { now })?.long)
      .toBe("It may have expired: the app doesn't know its expiry date. It may be overdue: the app doesn't know the hour meter's reading.")
  })
})

describe('timingText, due soon and OK', () => {
  it('months: the date itself, and on the task page the time left', () => {
    expect(timingText({ dueStatus: 'due_soon', dueTrigger: 'months', dueInDays: 22, nextDueDate: '2027-01-15' }, { now }))
      .toEqual({ color: 'warning', short: 'Jan 15', long: 'Next on Jan 15, in 22 days.' })
    expect(timingText({ dueStatus: 'ok', dueTrigger: 'months', dueInDays: 22, nextDueDate: '2027-01-15' }, { now }))
      .toEqual({ color: 'muted', short: 'Jan 15', long: 'Next on Jan 15, in 22 days.' })
  })

  it('months, one day left: "in 1 day"', () => {
    expect(timingText({ dueStatus: 'ok', dueTrigger: 'months', dueInDays: 1, nextDueDate: '2026-12-25' }, { now })?.long)
      .toBe('Next on Dec 25, in 1 day.')
  })

  it('months: the time left reads in months beyond 60 days', () => {
    expect(timingText({ dueStatus: 'ok', dueTrigger: 'months', dueInDays: 60, nextDueDate: '2027-02-22' }, { now })?.long)
      .toBe('Next on Feb 22, in 60 days.')
    expect(timingText({ dueStatus: 'ok', dueTrigger: 'months', dueInDays: 61, nextDueDate: '2027-02-23' }, { now })?.long)
      .toBe('Next on Feb 23, in 2 months.')
    expect(timingText({ dueStatus: 'ok', dueTrigger: 'months', dueInDays: 200, nextDueDate: '2027-07-13' }, { now }))
      .toEqual({ color: 'muted', short: 'Jul 13, 2027', long: 'Next on Jul 13, 2027, in 6 months.' })
  })

  it('hours: the hours left, and on the task page at how many hours', () => {
    expect(timingText({ dueStatus: 'due_soon', dueTrigger: 'hours', dueInHours: 118, nextDueHours: 630 }, { now }))
      .toEqual({ color: 'warning', short: '118\u00a0h left', long: 'Next at 630\u00a0h, 118\u00a0h left.' })
    expect(timingText({ dueStatus: 'ok', dueTrigger: 'hours', dueInHours: 118.4, nextDueHours: 630 }, { now })?.short)
      .toBe('118\u00a0h left')
  })

  it('hours: says "total" on an equipment with an hour-meter replacement', () => {
    expect(timingText({ dueStatus: 'due_soon', dueTrigger: 'hours', dueInHours: 118, nextDueHours: 3000 }, { now, totalHours: true })?.long)
      .toBe('Next at 3,000\u00a0h total, 118\u00a0h left.')
  })

  it('expiry: "Expires Jan 15", and on the task page the time left', () => {
    expect(timingText({ dueStatus: 'due_soon', dueTrigger: 'expiry', dueInDays: 22, nextDueDate: '2027-01-15' }, { now }))
      .toEqual({ color: 'warning', short: 'Expires Jan 15', long: 'Expires on Jan 15, in 22 days.' })
    expect(timingText({ dueStatus: 'ok', dueTrigger: 'expiry', dueInDays: 22, nextDueDate: '2027-01-15' }, { now })?.color)
      .toBe('muted')
  })

  it('OK with no driving trigger: "No date yet" (done in hours, never with a reading)', () => {
    expect(timingText({ dueStatus: 'ok' }, { now }))
      .toEqual({
        color: 'muted',
        short: 'No date yet',
        long: "No date yet: log it once with the hour meter's reading.",
      })
  })
})

describe('timingText, no due status', () => {
  it('is null for a task of a decommissioned equipment, never due', () => {
    expect(timingText({}, { now })).toBeNull()
    expect(timingText({ dueTrigger: 'months', dueInDays: -3 }, { now })).toBeNull()
  })

  it('is null when the driving amount is missing, rather than inventing one', () => {
    expect(timingText({ dueStatus: 'overdue', dueTrigger: 'months' }, { now })).toBeNull()
    expect(timingText({ dueStatus: 'overdue', dueTrigger: 'hours' }, { now })).toBeNull()
    expect(timingText({ dueStatus: 'due_soon', dueTrigger: 'hours' }, { now })).toBeNull()
  })
})

describe('atHours', () => {
  it('reads "480 h", in total hours and saying so on an equipment with a replacement', () => {
    expect(atHours(480, false)).toBe('480\u00a0h')
    expect(atHours(480, true)).toBe('480\u00a0h total')
    expect(atHours(3000, true)).toBe('3,000\u00a0h total')
  })

  it('is empty when the hours are unknown', () => {
    expect(atHours(null, false)).toBe('')
    expect(atHours(undefined, true)).toBe('')
  })
})
