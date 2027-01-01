import { describe, expect, it } from 'vitest'
import { dueTimingText } from '@/lib/dueTiming'

describe('dueTimingText', () => {
  it('renders the days of a months-driven task', () => {
    // How late a task is stays in days (doc/gui/design.md, "Dates and numbers").
    expect(dueTimingText({ dueTrigger: 'months', dueInDays: -3 })).toBe('3 days late')
    expect(dueTimingText({ dueTrigger: 'months', dueInDays: -1 })).toBe('1 day late')
    expect(dueTimingText({ dueTrigger: 'months', dueInDays: -75 })).toBe('75 days late')
    expect(dueTimingText({ dueTrigger: 'months', dueInDays: 0 })).toBe('Due today')
    expect(dueTimingText({ dueTrigger: 'months', dueInDays: 1 })).toBe('in 1 day')
    expect(dueTimingText({ dueTrigger: 'months', dueInDays: 12 })).toBe('in 12 days')
  })

  it('reads the time left in months beyond 60 days', () => {
    expect(dueTimingText({ dueTrigger: 'months', dueInDays: 60 })).toBe('in 60 days')
    expect(dueTimingText({ dueTrigger: 'months', dueInDays: 61 })).toBe('in 2 months')
    expect(dueTimingText({ dueTrigger: 'months', dueInDays: 200 })).toBe('in 6 months')
  })

  it('renders the hours of an hours-driven task', () => {
    expect(dueTimingText({ dueTrigger: 'hours', dueInHours: -120 })).toBe('120\u00a0h over')
    expect(dueTimingText({ dueTrigger: 'hours', dueInHours: 0.2 })).toBe('Due now')
    expect(dueTimingText({ dueTrigger: 'hours', dueInHours: 8 })).toBe('in 8\u00a0h')
  })

  it('renders the days of an expiry-driven task', () => {
    expect(dueTimingText({ dueTrigger: 'expiry', dueInDays: -3 })).toBe('Expired 3 days ago')
    expect(dueTimingText({ dueTrigger: 'expiry', dueInDays: -75 })).toBe('Expired 75 days ago')
    expect(dueTimingText({ dueTrigger: 'expiry', dueInDays: 0 })).toBe('Expires today')
    expect(dueTimingText({ dueTrigger: 'expiry', dueInDays: 20 })).toBe('Expires in 20 days')
    expect(dueTimingText({ dueTrigger: 'expiry', dueInDays: 61 })).toBe('Expires in 2 months')
  })

  it('shows the driving amount even when the other rule has one too', () => {
    expect(dueTimingText({ dueTrigger: 'hours', dueInHours: -500, dueInDays: 730 })).toBe('500\u00a0h over')
  })

  // Issue #103: an incomplete task has no amount, so its text names what it
  // lacks, whichever rule drives it.
  it('names everything an incomplete task lacks', () => {
    const incomplete = { dueStatus: 'incomplete' as const }
    expect(dueTimingText({ ...incomplete, dueTrigger: 'expiry', missing: ['expiry_date'] })).toBe('no expiry date')
    expect(dueTimingText({ ...incomplete, dueTrigger: 'months', missing: ['date_baseline'] })).toBe('never done, no in-service date')
    expect(dueTimingText({ ...incomplete, dueTrigger: 'hours', missing: ['hours_reading'] })).toBe('no hour meter reading')
    expect(dueTimingText({ ...incomplete, dueTrigger: 'months', missing: ['date_baseline', 'hours_reading'] }))
      .toBe('never done, no in-service date · no hour meter reading')
  })

  it('does not show the amount of the other rule as the timing of an incomplete task', () => {
    expect(dueTimingText({ dueStatus: 'incomplete', dueTrigger: 'hours', dueInDays: 78, missing: ['hours_reading'] })).toBe('no hour meter reading')
  })

  it('is empty when no rule applies or the hours amount is unknown', () => {
    expect(dueTimingText({})).toBe('')
    expect(dueTimingText({ dueTrigger: 'hours' })).toBe('')
  })
})
