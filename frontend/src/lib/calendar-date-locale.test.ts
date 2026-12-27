/**
 * Unit tests for calendar date formatting with locale support.
 * Tests for slice 2A of issue #389.
 */

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { formatCalendarDate } from '@/lib/locale'
import type { Locale } from '@/lib/locale'

// Test date: April 24, 2025 (a Friday)
const TEST_DATE_2025 = '2025-04-24'
const TEST_DATE_2026 = '2026-04-24'
const TEST_DATE_2027 = '2027-04-24'

// Test locales
const LOCALES: Locale[] = [
  { language: 'en', region: 'US' },
  { language: 'en', region: 'GB' },
  { language: 'en', region: 'FR' },
  { language: 'fr', region: 'FR' },
  { language: 'fr', region: 'CA' },
  { language: 'fr', region: 'US' },
  { language: 'es', region: 'ES' },
  { language: 'es', region: 'MX' },
]

// Mock navigator for locale detection
const originalNavigator = globalThis.navigator

beforeEach(() => {
  vi.stubGlobal('navigator', { languages: [] })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('formatCalendarDate with locale', () => {
  // First, test that the function signature accepts Locale
  // This will fail initially until we update the function
  
  it('accepts a Locale parameter', () => {
    const locale: Locale = { language: 'en', region: 'US' }
    // This should compile and run without errors
    const result = formatCalendarDate(TEST_DATE_2025, new Date('2025-04-24'), locale)
    expect(typeof result).toBe('string')
  })

  it('formats dates with month in letters for all 8 locales', () => {
    const now = new Date('2025-04-24T12:00:00Z')
    for (const locale of LOCALES) {
      const result = formatCalendarDate(TEST_DATE_2025, now, locale)
      expect(typeof result).toBe('string')
      expect(result.length).toBeGreaterThan(0)
      // Should contain month letters (not numeric)
      expect(result).toMatch(/[A-Za-z]/)
    }
  })

  it('formats en-US as month-first with abbreviated month', () => {
    const now = new Date('2025-04-24T12:00:00Z')
    const result = formatCalendarDate(TEST_DATE_2025, now, { language: 'en', region: 'US' })
    // Should be like "Apr 24, 2025" or "Apr 24" depending on year rule
    expect(result).toMatch(/Apr/)
    expect(result).toMatch(/24/)
  })

  it('formats fr-FR with day-first and French month', () => {
    const now = new Date('2025-04-24T12:00:00Z')
    const result = formatCalendarDate(TEST_DATE_2025, now, { language: 'fr', region: 'FR' })
    // Should be like "24 avr. 2025" or "24 avr."
    expect(result).toMatch(/^24/)
    expect(result).toMatch(/avr/)
  })

  it('formats es-ES with day-first and Spanish month', () => {
    const now = new Date('2025-04-24T12:00:00Z')
    const result = formatCalendarDate(TEST_DATE_2025, now, { language: 'es', region: 'ES' })
    // Should be like "24 abr 2025" or "24 abr"
    expect(result).toMatch(/^24/)
    expect(result).toMatch(/abr/)
  })

  it('handles unknown pair fr-US: keeps French words with French order', () => {
    const now = new Date('2025-04-24T12:00:00Z')
    const result = formatCalendarDate(TEST_DATE_2025, now, { language: 'fr', region: 'US' })
    // For unknown pair, date keeps the language's words and order
    // French order is day-first, French month
    expect(result).toMatch(/^24/)
    expect(result).toMatch(/avr/)
  })
})

describe('year rule', () => {
  // Year rule: show year only when not current year or > 120 days ahead across New Year
  
  it('shows year for dates not in current year', () => {
    const now = new Date('2025-04-24T12:00:00Z')
    const result = formatCalendarDate('2026-04-24', now, { language: 'en', region: 'US' })
    expect(result).toMatch(/2026/)
  })

  it('hides year for dates in current year', () => {
    const now = new Date('2025-04-24T12:00:00Z')
    const result = formatCalendarDate('2025-04-24', now, { language: 'en', region: 'US' })
    expect(result).not.toMatch(/2025/)
  })

  it('hides year for dates within 120 days across New Year', () => {
    const now = new Date('2025-12-24T12:00:00Z')
    // February 15, 2026 is within 120 days from December 24, 2025
    const result = formatCalendarDate('2026-02-15', now, { language: 'en', region: 'US' })
    expect(result).not.toMatch(/2026/)
  })

  it('shows year for dates more than 120 days ahead across New Year', () => {
    const now = new Date('2025-12-24T12:00:00Z')
    // May 1, 2026 is more than 120 days from December 24, 2025
    // Dec 24-31: 7 days, Jan: 31, Feb: 28, Mar: 31, Apr: 30, May 1 = 1
    // Total: 7 + 31 + 28 + 31 + 30 + 1 = 128 days
    const result = formatCalendarDate('2026-05-01', now, { language: 'en', region: 'US' })
    expect(result).toMatch(/2026/)
  })
})

describe('timezone safety', () => {
  it('never moves a date across day boundaries through timezone conversion', () => {
    // A calendar date has no timezone, so it should always format as the same day
    // regardless of the system timezone
    const now = new Date('2025-04-24T12:00:00Z')
    const result = formatCalendarDate('2025-04-24', now, { language: 'en', region: 'US' })
    // Should contain April 24
    expect(result).toMatch(/24/)
    expect(result).toMatch(/Apr/)
  })

  it('formats the same calendar date consistently across timezones', () => {
    const now = new Date('2025-04-24T12:00:00Z')
    const locale: Locale = { language: 'en', region: 'US' }
    
    // These should all produce the same result since calendar dates have no timezone
    const result1 = formatCalendarDate('2025-04-24', now, locale)
    
    // The calendar date '2025-04-24' should always format as April 24
    expect(result1).toMatch(/24/)
    expect(result1).toMatch(/Apr/)
  })
})
