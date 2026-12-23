import { describe, expect, it } from 'vitest'
import { dueTimingText } from '@/lib/dueTiming'

describe('dueTimingText', () => {
  it('renders the days of a months-driven task', () => {
    expect(dueTimingText({ dueTrigger: 'months', dueInDays: -3 })).toBe('3d ago')
    expect(dueTimingText({ dueTrigger: 'months', dueInDays: 0 })).toBe('today')
    expect(dueTimingText({ dueTrigger: 'months', dueInDays: 12 })).toBe('in 12d')
  })

  it('renders the hours of an hours-driven task', () => {
    expect(dueTimingText({ dueTrigger: 'hours', dueInHours: -120 })).toBe('120 h ago')
    expect(dueTimingText({ dueTrigger: 'hours', dueInHours: 0.2 })).toBe('now')
    expect(dueTimingText({ dueTrigger: 'hours', dueInHours: 8 })).toBe('in 8 h')
  })

  it('shows the driving amount even when the other rule has one too', () => {
    expect(dueTimingText({ dueTrigger: 'hours', dueInHours: -500, dueInDays: 730 })).toBe('500 h ago')
  })

  // Issue #103: an incomplete task has no amount, so its text names what it
  // lacks, whichever rule drives it.
  it('names everything an incomplete task lacks', () => {
    const incomplete = { dueStatus: 'incomplete' as const }
    expect(dueTimingText({ ...incomplete, dueTrigger: 'expiry', missing: ['expiry_date'] })).toBe('no expiry date')
    expect(dueTimingText({ ...incomplete, dueTrigger: 'months', missing: ['date_baseline'] })).toBe('never done, no commissioning date')
    expect(dueTimingText({ ...incomplete, dueTrigger: 'hours', missing: ['hours_reading'] })).toBe('no hour-meter reading')
    expect(dueTimingText({ ...incomplete, dueTrigger: 'months', missing: ['date_baseline', 'hours_reading'] }))
      .toBe('never done, no commissioning date · no hour-meter reading')
  })

  it('does not show the amount of the other rule as the timing of an incomplete task', () => {
    expect(dueTimingText({ dueStatus: 'incomplete', dueTrigger: 'hours', dueInDays: 78, missing: ['hours_reading'] })).toBe('no hour-meter reading')
  })

  it('is empty when no rule applies or the hours amount is unknown', () => {
    expect(dueTimingText({})).toBe('')
    expect(dueTimingText({ dueTrigger: 'hours' })).toBe('')
  })
})
