import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatTimestampDate, fromApiTimestamp, isHoursStale, relativeTime } from '@/lib/timestamp'

// 22:30 UTC on 21 June 2026 is already 22 June east of UTC.
const LATE_UTC = '2026-06-21T22:30:00Z'

const NOW = new Date('2026-06-22T12:00:00Z')
const MS_PER_HOUR = 60 * 60 * 1000
const MS_PER_DAY = 24 * MS_PER_HOUR

function ago(ms: number): string {
  return new Date(NOW.getTime() - ms).toISOString()
}

afterEach(() => {
  vi.useRealTimers()
})

describe('formatTimestampDate', () => {
  it('shows the local day in the short date format with locale-aware ordering', () => {
    vi.useFakeTimers({ now: NOW })
    // LATE_UTC is 21 June in the zones behind UTC, 22 June in the ones ahead;
    // every zone's today is in June 2026, so no year shows.
    // With en-US locale (default), dates use month-day format.
    const expected: Record<string, string> = {
      'UTC': 'Jun 21',
      'Europe/Paris': 'Jun 22',
      'Pacific/Kiritimati': 'Jun 22',
      'America/New_York': 'Jun 21',
      'Pacific/Pago_Pago': 'Jun 21',
    }
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (zone in expected) expect(formatTimestampDate(LATE_UTC)).toBe(expected[zone])
    expect(formatTimestampDate(new Date(LATE_UTC))).toBe(formatTimestampDate(LATE_UTC))
  })

  it('shows nothing for a missing or invalid timestamp', () => {
    expect(formatTimestampDate(undefined)).toBe('')
    expect(formatTimestampDate(null)).toBe('')
    expect(formatTimestampDate('not a date')).toBe('')
  })
})

describe('fromApiTimestamp', () => {
  it('keeps the moment, as an ISO string in UTC', () => {
    expect(fromApiTimestamp(new Date(LATE_UTC))).toBe('2026-06-21T22:30:00.000Z')
    expect(formatTimestampDate(fromApiTimestamp(new Date(LATE_UTC)))).toBe(formatTimestampDate(LATE_UTC))
  })

  it('reads a missing or invalid value as no timestamp', () => {
    expect(fromApiTimestamp(undefined)).toBeUndefined()
    expect(fromApiTimestamp(null)).toBeUndefined()
    expect(fromApiTimestamp(new Date('not a date'))).toBeUndefined()
  })
})

describe('relativeTime', () => {
  it('counts the time elapsed since the moment, in days under 60 days', () => {
    vi.useFakeTimers({ now: NOW })
    // Under a day, as an hour-meter reading's age does (doc/gui/design.md, "Dates and
    // numbers": time passed is in days, then in months — never an "m" that
    // reads as months).
    expect(relativeTime(ago(30 * 1000))).toBe('today')
    expect(relativeTime(ago(5 * 60 * 1000))).toBe('today')
    expect(relativeTime(ago(3 * MS_PER_HOUR))).toBe('today')
    expect(relativeTime(ago(23 * MS_PER_HOUR))).toBe('today')
    expect(relativeTime(ago(MS_PER_DAY))).toBe('1 day ago')
    expect(relativeTime(ago(2 * MS_PER_DAY))).toBe('2 days ago')
    expect(relativeTime(new Date(ago(2 * MS_PER_DAY)))).toBe('2 days ago')
  })

  it('reads in days up to 60 days, then in months', () => {
    vi.useFakeTimers({ now: NOW })
    expect(relativeTime(ago(30 * MS_PER_DAY))).toBe('30 days ago')
    expect(relativeTime(ago(60 * MS_PER_DAY))).toBe('60 days ago')
    expect(relativeTime(ago(61 * MS_PER_DAY))).toBe('2 months ago')
    expect(relativeTime(ago(65 * MS_PER_DAY))).toBe('2 months ago')
    expect(relativeTime(ago(400 * MS_PER_DAY))).toBe('13 months ago')
  })

  it('says never for a missing timestamp', () => {
    expect(relativeTime(undefined)).toBe('never')
    expect(relativeTime(null)).toBe('never')
  })
})

describe('hour-meter freshness', () => {
  it('is stale after 7 days', () => {
    vi.useFakeTimers({ now: NOW })
    expect(isHoursStale(ago(6 * MS_PER_DAY))).toBe(false)
    expect(isHoursStale(ago(8 * MS_PER_DAY))).toBe(true)
  })

  it('is stale when the hour-meter was never read', () => {
    expect(isHoursStale(undefined)).toBe(true)
  })
})
