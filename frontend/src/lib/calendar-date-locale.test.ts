/**
 * Calendar dates on screen, in the locale's format: doc/gui/design.md,
 * "Dates and numbers". This file runs once per timezone (Vitest projects in
 * vite.config.ts); every expectation holds in any of them.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { formatCalendarDate, formatDate, formatLongDate, type Locale } from '@/lib/locale'

const DATE = '2025-04-24'
const DAY = new Date(DATE + 'T00:00:00Z')

const TABLE: [Locale, { short: string, full: string, long: string }][] = [
  [{ language: 'en', region: 'US' }, { short: 'Apr 24', full: 'Apr 24, 2025', long: 'Thursday, April 24' }],
  [{ language: 'en', region: 'GB' }, { short: '24 Apr', full: '24 Apr 2025', long: 'Thursday 24 April' }],
  [{ language: 'en', region: 'FR' }, { short: '24 Apr', full: '24 Apr 2025', long: 'Thursday, 24 April' }],
  [{ language: 'fr', region: 'FR' }, { short: '24 avr.', full: '24 avr. 2025', long: 'jeudi 24 avril' }],
  [{ language: 'fr', region: 'CA' }, { short: '24 avr.', full: '24 avr. 2025', long: 'jeudi 24 avril' }],
  [{ language: 'fr', region: 'US' }, { short: '24 avr.', full: '24 avr. 2025', long: 'jeudi 24 avril' }],
  [{ language: 'es', region: 'ES' }, { short: '24 abr', full: '24 abr 2025', long: 'jueves, 24 de abril' }],
  [{ language: 'es', region: 'MX' }, { short: '24 abr', full: '24 abr 2025', long: 'jueves, 24 de abril' }],
]

afterEach(() => {
  vi.useRealTimers()
  i18n.loadAndActivate({ locale: 'en-US', messages: en })
})

describe('a date in each locale', () => {
  it.each(TABLE)('%o', (locale, { short, full, long }) => {
    expect(formatCalendarDate(DATE, new Date(2025, 5, 1), locale)).toBe(short)
    expect(formatCalendarDate(DATE, new Date(2027, 5, 1), locale)).toBe(full)
    expect(formatDate(DAY, locale)).toBe(full)
    expect(formatLongDate(DAY, locale)).toBe(long)
  })

  it('is written in the locale in use when none is given', () => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: fr })
    expect(formatCalendarDate(DATE, new Date(2025, 5, 1))).toBe('24 avr.')
    expect(formatDate(DAY)).toBe('24 avr. 2025')
    expect(formatLongDate(DAY)).toBe('jeudi 24 avril')
    i18n.loadAndActivate({ locale: 'en-GB', messages: en })
    expect(formatCalendarDate(DATE, new Date(2025, 5, 1))).toBe('24 Apr')
  })
})

describe('year rule', () => {
  const JUNE_NOW = new Date('2026-06-22T12:00:00Z')
  const DECEMBER_NOW = new Date('2026-12-24T12:00:00Z')

  it('leaves the year out of a date of the current year', () => {
    vi.useFakeTimers({ now: JUNE_NOW })
    expect(formatCalendarDate('2026-04-24')).toBe('Apr 24')
    expect(formatCalendarDate('2026-12-15')).toBe('Dec 15')
    expect(formatCalendarDate('2025-04-24')).toBe('Apr 24, 2025')
    expect(formatCalendarDate('2027-06-01')).toBe('Jun 1, 2027')
  })

  it('leaves the year out of a date in the next 120 days, even across New Year', () => {
    vi.useFakeTimers({ now: DECEMBER_NOW })
    expect(formatCalendarDate('2027-02-15')).toBe('Feb 15')
    expect(formatCalendarDate('2027-12-01')).toBe('Dec 1, 2027')
  })

  it('counts the 120 days in whole days from the local today', () => {
    vi.useFakeTimers({ now: DECEMBER_NOW })
    const now = new Date()
    const base = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
    const inDays = (days: number) => new Date(base + days * 86400000).toISOString().substring(0, 10)
    // All three days land in April 2027, another calendar year: only the
    // 120-day rule can leave the year out, and it does through the 120th day.
    expect(formatCalendarDate(inDays(119))).not.toMatch(/\d{4}/)
    expect(formatCalendarDate(inDays(120))).not.toMatch(/\d{4}/)
    expect(formatCalendarDate(inDays(121))).toMatch(/, \d{4}$/)
  })

  it('keeps the year of a past date of another year, however recent', () => {
    vi.useFakeTimers({ now: new Date('2027-01-15T12:00:00Z') })
    expect(formatCalendarDate('2026-12-20')).toBe('Dec 20, 2026')
  })

  it('shows nothing for a missing or invalid date', () => {
    expect(formatCalendarDate(undefined)).toBe('')
    expect(formatCalendarDate(null)).toBe('')
    expect(formatCalendarDate('2026-02-30')).toBe('')
    expect(formatCalendarDate('not a date')).toBe('')
  })
})
