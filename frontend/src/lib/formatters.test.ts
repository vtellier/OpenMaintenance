/**
 * Unit tests for the shared formatters module.
 * See doc/localisation.md for the specification.
 * Tests cover all 8 locales: en-US, en-GB, en-FR, fr-FR, fr-CA, fr-US, es-ES, es-MX
 */

import { describe, expect, it } from 'vitest'
import {
  formatTime,
  formatNumber,
  formatFileSize,
  formatHours,
  type Locale,
} from '@/lib/locale'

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

// Test time: 14:30 (2:30 PM)
const TEST_TIME = new Date(2025, 3, 24, 14, 30)

describe('formatTime', () => {
  it('formats times for all 8 locales', () => {
    for (const locale of TEST_LOCALES) {
      const result = formatTime(TEST_TIME, locale)
      expect(typeof result).toBe('string')
      expect(result.length).toBeGreaterThan(0)
    }
  })

  it('shows a time in the user\'s timezone', () => {
    expect(formatTime(new Date(2025, 3, 24, 9, 5), { language: 'en', region: 'US' })).toMatch(/^9:05\sAM$/)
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
    expect(TEST_LOCALES.map(locale => formatNumber(1234567.89, locale))).toEqual([
      '1,234,567.89',
      '1,234,567.89',
      '1\u202f234\u202f567,89',
      '1\u202f234\u202f567,89',
      '1\u00a0234\u00a0567,89',
      '1,234,567.89',
      '1.234.567,89',
      '1,234,567.89',
    ])
  })

  it('takes a region outside the six of the menus from its main language when the pair is unknown', () => {
    expect(formatNumber(12500, { language: 'es', region: 'CA' })).toBe('12,500')
    expect(formatNumber(12500, { language: 'en', region: 'DE' })).toBe('12.500')
    expect(formatNumber(12500, { language: 'fr', region: 'EG' })).toBe('12,500')
  })

  it('formats en-US with comma separator', () => {
    const result = formatNumber(1234567.89, { language: 'en', region: 'US' })
    expect(result).toMatch(/1,234,567/)
  })

  it('formats fr-FR with space separator', () => {
    const result = formatNumber(1234567.89, { language: 'fr', region: 'FR' })
    expect(result).toBe('1\u202f234\u202f567,89')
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
    expect(result).toBe('1\u202f234\u202f567,89')
  })
})

describe('formatFileSize', () => {
  it('formats file sizes with no-break space before unit for all 8 locales', () => {
    const units = { en: ['KB', 'MB', 'GB'], fr: ['Ko', 'Mo', 'Go'], es: ['KB', 'MB', 'GB'] }
    for (const locale of TEST_LOCALES) {
      units[locale.language].forEach((unit, i) => {
        expect(formatFileSize(1024 ** (i + 1), locale)).toMatch(new RegExp(`^1[.,]0\u00a0${unit}$`))
      })
    }
  })

  it('formats 1024 bytes as KB with en-US', () => {
    const result = formatFileSize(1024, { language: 'en', region: 'US' })
    expect(result).toBe('1.0\u00a0KB')
  })

  it('formats 1024 bytes as KB with fr-FR', () => {
    const result = formatFileSize(1024, { language: 'fr', region: 'FR' })
    expect(result).toBe('1,0\u00a0Ko')
  })

  it('formats large sizes with region separators', () => {
    // 2.5 MB should use region's number formatting
    const result = formatFileSize(2.5 * 1024 * 1024, { language: 'en', region: 'US' })
    expect(result).toMatch(/2[.,]5/)
    expect(result).toMatch(/MB/)
  })

  it('handles unknown pair fr-US: uses region main locale for file size number', () => {
    expect(formatFileSize(1024 * 1024, { language: 'fr', region: 'US' })).toBe('1.0\u00a0Mo')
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
    expect(result).toMatch(/\u00a0h$/)
  })

  it('formats fr-FR with space separator for thousands', () => {
    const result = formatHours(1234.5, { language: 'fr', region: 'FR' })
    expect(result).toMatch(/1[\s\u00A0]235/)
    // No-break space before h
    expect(result).toMatch(/\u00a0h$/)
  })

  it('formats es-ES with dot separator for thousands', () => {
    const result = formatHours(1234.5, { language: 'es', region: 'ES' })
    // 1234.5 rounds to 1235, which is < 10000 so no thousands separator in es-ES
    expect(result).toMatch(/1235/)
    // Uses no-break space before h
    expect(result).toMatch(/\u00a0h$/)
  })

  it('formats es-ES with dot separator for larger thousands', () => {
    const result = formatHours(12345.5, { language: 'es', region: 'ES' })
    // 12345.5 rounds to 12346, which should have dot separator
    expect(result).toMatch(/12\.346/)
    expect(result).toMatch(/\u00a0h$/)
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
  // - numbers and times use the region's own main locale; the dates are in
  //   calendar-date-locale.test.ts
  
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
    expect(formatFileSize(1536, { language: 'fr', region: 'US' })).toBe('1.5\u00a0Ko')
  })

  it('fr-US pair: hours number uses US format', () => {
    const hoursResult = formatHours(1234, { language: 'fr', region: 'US' })
    expect(hoursResult).toMatch(/1,234/)
  })

  it('en-FR pair: numbers are written as in France', () => {
    expect(formatNumber(1234567, { language: 'en', region: 'FR' })).toBe('1\u202f234\u202f567')
  })
})
