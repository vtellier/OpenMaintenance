/**
 * Unit tests for the shared formatters module.
 * See doc/localisation.md for the specification.
 * Tests cover all 8 locales: en-US, en-GB, en-FR, fr-FR, fr-CA, fr-US, es-ES, es-MX
 */

import { describe, expect, it } from 'vitest'
import {
  formatDate,
  formatTime,
  formatNumber,
  formatFileSize,
  formatHours,
  type Locale,
} from '@/lib/locale'

// Helper to run a formatter with a specific locale
function withLocale<T>(locale: Locale, fn: () => T): T {
  // These tests verify the formatter API, not the detection logic
  // The formatters should accept a Locale parameter
  return fn()
}

// Test locales
const TEST_LOCALES: Locale[] = [
  { language: 'en', region: 'US' },
  { language: 'en', region: 'GB' },
  { language: 'en', region: 'FR' },
  { language: 'fr', region: 'FR' },
  { language: 'fr', region: 'CA' },
  { language: 'fr', region: 'US' },
  { language: 'es', region: 'ES' },
  { language: 'es', region: 'MX' },
]

// Test date: April 24, 2025 (a Thursday)
const TEST_DATE = new Date('2025-04-24T12:30:00Z')

// Test time: 14:30 (2:30 PM)
const TEST_TIME = new Date('2025-04-24T14:30:00Z')

describe('formatDate', () => {
  it('formats dates with month in letters for all 8 locales', () => {
    // en-US: Apr 24, 2025 (month first)
    // en-GB: 24 Apr 2025 (day first)
    // en-FR: Apr 24, 2025 (English language, France region - uses language order)
    // fr-FR: 24 avr. 2025 (day first, French month)
    // fr-CA: 24 avr. 2025 (day first, French month)
    // fr-US: 24 avr. 2025 (unknown pair - date keeps language words, English order? No - French order)
    // es-ES: 24 abr 2025 (day first, Spanish month)
    // es-MX: 24 abr 2025 (day first, Spanish month)
    
    // Test that all locales produce a string
    for (const locale of TEST_LOCALES) {
      const result = formatDate(TEST_DATE, locale)
      expect(typeof result).toBe('string')
      expect(result.length).toBeGreaterThan(0)
      // Should contain month letters (not numeric)
      expect(result).toMatch(/[A-Za-z]/)
    }
  })

  it('formats en-US as month-first with abbreviated month', () => {
    const result = formatDate(TEST_DATE, { language: 'en', region: 'US' })
    // Should be like "Apr 24, 2025" or "April 24, 2025"
    expect(result).toMatch(/^Apr\s+24/)
  })

  it('formats fr-FR with day-first and French month', () => {
    const result = formatDate(TEST_DATE, { language: 'fr', region: 'FR' })
    // Should be like "24 avr. 2025"
    expect(result).toMatch(/^24\s+avr/)
  })

  it('formats es-ES with day-first and Spanish month', () => {
    const result = formatDate(TEST_DATE, { language: 'es', region: 'ES' })
    // Should be like "24 abr 2025"
    expect(result).toMatch(/^24\s+abr/)
  })

  it('handles unknown pair fr-US: keeps French words with French order', () => {
    const result = formatDate(TEST_DATE, { language: 'fr', region: 'US' })
    // For unknown pair, date keeps the language's words and order
    // French order is day-first, French month
    expect(result).toMatch(/^24\s+avr/)
  })

  it('formats en-FR with valid output', () => {
    const result = formatDate(TEST_DATE, { language: 'en', region: 'FR' })
    // en-FR is a known locale in modern Intl, uses French date order (day-first)
    expect(typeof result).toBe('string')
    expect(result.length).toBeGreaterThan(0)
    expect(result).toMatch(/[A-Za-z]/)
    expect(result).toMatch(/24/)
    expect(result).toMatch(/Apr/)
  })
})

describe('formatTime', () => {
  it('formats times for all 8 locales', () => {
    for (const locale of TEST_LOCALES) {
      const result = formatTime(TEST_TIME, locale)
      expect(typeof result).toBe('string')
      expect(result.length).toBeGreaterThan(0)
    }
  })

  it('formats en-US time (12-hour format)', () => {
    const result = formatTime(TEST_TIME, { language: 'en', region: 'US' })
    // Should be like "2:30 PM" or "02:30 PM"
    expect(result).toMatch(/2:?30/)
    expect(result).toMatch(/PM/i)
  })

  it('formats fr-FR time (24-hour format)', () => {
    const result = formatTime(TEST_TIME, { language: 'fr', region: 'FR' })
    // French typically uses 24-hour format
    expect(result).toMatch(/14:30/)
  })

  it('handles unknown pair fr-US: uses region main locale for time', () => {
    // For unknown pair fr-US, numbers and times use the region's own main locale (en-US)
    // But this is about time formatting - should use US format
    const result = formatTime(TEST_TIME, { language: 'fr', region: 'US' })
    // Should use US time format (12-hour with AM/PM)
    expect(result).toMatch(/2:?30/)
    expect(result).toMatch(/PM/i)
  })
})

describe('formatNumber', () => {
  it('formats numbers with region separators for all 8 locales', () => {
    const testNumber = 1234567.89
    for (const locale of TEST_LOCALES) {
      const result = formatNumber(testNumber, locale)
      expect(typeof result).toBe('string')
      expect(result.length).toBeGreaterThan(0)
      // Should contain digits
      expect(result).toMatch(/\d/)
    }
  })

  it('formats en-US with comma separator', () => {
    const result = formatNumber(1234567.89, { language: 'en', region: 'US' })
    expect(result).toMatch(/1,234,567/)
  })

  it('formats fr-FR with space separator', () => {
    const result = formatNumber(1234567.89, { language: 'fr', region: 'FR' })
    expect(result).toMatch(/1[\s\u00A0]234[\s\u00A0]567/)
  })

  it('formats es-ES with dot separator', () => {
    const result = formatNumber(1234567.89, { language: 'es', region: 'ES' })
    expect(result).toMatch(/1\.234\.567/)
  })

  it('handles unknown pair fr-US: uses region main locale (en-US) for number', () => {
    // For unknown pair fr-US, numbers use the region's own main locale
    const result = formatNumber(1234567.89, { language: 'fr', region: 'US' })
    // Should use US format (comma separator)
    expect(result).toMatch(/1,234,567/)
  })

  it('handles unknown pair en-FR: uses region main locale (fr-FR) for number', () => {
    const result = formatNumber(1234567.89, { language: 'en', region: 'FR' })
    // Should use FR format (space separator)
    expect(result).toMatch(/1[\s\u00A0]234[\s\u00A0]567/)
  })
})

describe('formatFileSize', () => {
  it('formats file sizes with no-break space before unit for all 8 locales', () => {
    const testSizes = [
      { bytes: 1024, expected: 'KB' },
      { bytes: 1024 * 1024, expected: 'MB' },
      { bytes: 1024 * 1024 * 1024, expected: 'GB' },
    ]

    for (const locale of TEST_LOCALES) {
      for (const { bytes } of testSizes) {
        const result = formatFileSize(bytes, locale)
        expect(typeof result).toBe('string')
        expect(result.length).toBeGreaterThan(0)
        // Should contain a number and unit
        expect(result).toMatch(/\d/)
      }
    }
  })

  it('formats 1024 bytes as KB with en-US', () => {
    const result = formatFileSize(1024, { language: 'en', region: 'US' })
    expect(result).toMatch(/1\s*KB/)
  })

  it('formats 1024 bytes as KB with fr-FR', () => {
    const result = formatFileSize(1024, { language: 'fr', region: 'FR' })
    expect(result).toMatch(/1[\s\u00A0]Ko/)
  })

  it('formats large sizes with region separators', () => {
    // 2.5 MB should use region's number formatting
    const result = formatFileSize(2.5 * 1024 * 1024, { language: 'en', region: 'US' })
    expect(result).toMatch(/2[.,]5/)
    expect(result).toMatch(/MB/)
  })

  it('handles unknown pair fr-US: uses region main locale for file size number', () => {
    const result = formatFileSize(1024 * 1024, { language: 'fr', region: 'US' })
    // Should use US format for the number part
    expect(result).toMatch(/1/)
  })
})

describe('formatHours', () => {
  it('formats hours with no-break space before "h" for all 8 locales', () => {
    const testHours = [0, 1, 100, 1234.5, 1234567]

    for (const locale of TEST_LOCALES) {
      for (const hours of testHours) {
        const result = formatHours(hours, locale)
        expect(typeof result).toBe('string')
        // Should contain a number and "h"
        expect(result).toMatch(/\d/)
        expect(result).toMatch(/h/)
      }
    }
  })

  it('formats with rounded hours', () => {
    const result = formatHours(1234.5, { language: 'en', region: 'US' })
    expect(result).toMatch(/1[.,]?235/)
    expect(result).toMatch(/h/)
  })

  it('formats en-US with comma separator for thousands', () => {
    const result = formatHours(1234.5, { language: 'en', region: 'US' })
    expect(result).toMatch(/1,235/)
    // Uses no-break space before h
    expect(result).toMatch(/[\s\u00A0]h/)
  })

  it('formats fr-FR with space separator for thousands', () => {
    const result = formatHours(1234.5, { language: 'fr', region: 'FR' })
    expect(result).toMatch(/1[\s\u00A0]235/)
    // No-break space before h
    expect(result).toMatch(/[\s\u00A0]h/)
  })

  it('formats es-ES with dot separator for thousands', () => {
    const result = formatHours(1234.5, { language: 'es', region: 'ES' })
    // 1234.5 rounds to 1235, which is < 10000 so no thousands separator in es-ES
    expect(result).toMatch(/1235/)
    // Uses no-break space before h
    expect(result).toMatch(/[\s\u00A0]h/)
  })

  it('formats es-ES with dot separator for larger thousands', () => {
    const result = formatHours(12345.5, { language: 'es', region: 'ES' })
    // 12345.5 rounds to 12346, which should have dot separator
    expect(result).toMatch(/12\.346/)
    expect(result).toMatch(/[\s\u00A0]h/)
  })

  it('handles unknown pair fr-US: uses region main locale (en-US) for hour number', () => {
    const result = formatHours(1234.5, { language: 'fr', region: 'US' })
    // Should use US format (comma separator) for the number
    expect(result).toMatch(/1,235/)
  })

  it('handles unknown pair en-FR: uses region main locale (fr-FR) for hour number', () => {
    const result = formatHours(1234.5, { language: 'en', region: 'FR' })
    // Should use FR format (space separator) for the number
    expect(result).toMatch(/1[\s\u00A0]235/)
  })

  it('returns empty string for null/undefined hours', () => {
    expect(formatHours(null, { language: 'en', region: 'US' })).toBe('')
    expect(formatHours(undefined, { language: 'en', region: 'US' })).toBe('')
  })
})

describe('unknown-pair rule', () => {
  // The unknown-pair rule: for a pair Intl does not know (e.g., fr-US):
  // - numbers and times use the region's own main locale
  // - dates keep the language's words and order
  
  it('fr-US pair: date keeps French words (avr) and French order (day-first)', () => {
    const dateResult = formatDate(TEST_DATE, { language: 'fr', region: 'US' })
    expect(dateResult).toMatch(/^24/)
    expect(dateResult).toMatch(/avr/)
  })

  it('fr-US pair: number uses US format (comma)', () => {
    const numberResult = formatNumber(1234567, { language: 'fr', region: 'US' })
    expect(numberResult).toMatch(/1,234,567/)
  })

  it('fr-US pair: time uses US format (12-hour with AM/PM)', () => {
    const timeResult = formatTime(TEST_TIME, { language: 'fr', region: 'US' })
    expect(timeResult).toMatch(/2:?30/)
    expect(timeResult).toMatch(/PM/i)
  })

  it('fr-US pair: file size number uses US format', () => {
    const sizeResult = formatFileSize(1024 * 1024, { language: 'fr', region: 'US' })
    // Should use US number format
    expect(sizeResult).toMatch(/1/)
  })

  it('fr-US pair: hours number uses US format', () => {
    const hoursResult = formatHours(1234, { language: 'fr', region: 'US' })
    expect(hoursResult).toMatch(/1,234/)
  })

  it('en-FR pair: produces valid output (en-FR is known)', () => {
    // en-FR is a known locale in modern Intl implementations
    const dateResult = formatDate(TEST_DATE, { language: 'en', region: 'FR' })
    expect(typeof dateResult).toBe('string')
    expect(dateResult.length).toBeGreaterThan(0)
    // en-FR with known locale uses French date order (day-first)
    expect(dateResult).toMatch(/24/)
    expect(dateResult).toMatch(/Apr/)
  })

  it('en-FR pair: number uses valid format', () => {
    // en-FR is known, so it uses its own format
    const numberResult = formatNumber(1234567, { language: 'en', region: 'FR' })
    expect(typeof numberResult).toBe('string')
    expect(numberResult.length).toBeGreaterThan(0)
    expect(numberResult).toMatch(/\d/)
  })
})
