import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { messages as es } from '@/locales/es/messages'
import { lastReadingHint } from '@/lib/equipmentForm'
import { formatFileSize, formatHours, interventionReadingsText } from '@/lib/format'
import { hourBarOf } from '@/lib/hourMeterRows'

const CATALOGS = { en, fr, es }

function use(locale: string) {
  i18n.loadAndActivate({ locale, messages: CATALOGS[locale.split('-')[0] as keyof typeof CATALOGS] })
}

afterEach(() => use('en-US'))

const SIZES = [500, 1536, 10 * 1024, 99 * 1024, 5.5 * 1024 * 1024, 25 * 1024 * 1024, 1234.4 * 1024 * 1024]

describe('a file size in the language and region in use', () => {
  it.each([
    ['en-US', ['500 B', '1.5 KB', '10 KB', '99 KB', '5.5 MB', '25 MB', '1.2 GB']],
    ['en-GB', ['500 B', '1.5 KB', '10 KB', '99 KB', '5.5 MB', '25 MB', '1.2 GB']],
    ['fr-FR', ['500 o', '1,5 Ko', '10 Ko', '99 Ko', '5,5 Mo', '25 Mo', '1,2 Go']],
    ['fr-CA', ['500 o', '1,5 Ko', '10 Ko', '99 Ko', '5,5 Mo', '25 Mo', '1,2 Go']],
    ['fr-US', ['500 o', '1.5 Ko', '10 Ko', '99 Ko', '5.5 Mo', '25 Mo', '1.2 Go']],
    ['es-ES', ['500 B', '1,5 KB', '10 KB', '99 KB', '5,5 MB', '25 MB', '1,2 GB']],
    ['es-MX', ['500 B', '1.5 KB', '10 KB', '99 KB', '5.5 MB', '25 MB', '1.2 GB']],
  ])('%s', (locale, expected) => {
    use(locale)
    expect(SIZES.map(size => formatFileSize(size))).toEqual(expected.map(text => text.replace(' ', '\u00a0')))
  })

  it('separates thousands', () => {
    expect(formatFileSize(1023)).toBe('1,023\u00a0B')
    use('fr-FR')
    expect(formatFileSize(1023)).toBe('1\u202f023\u00a0o')
  })
})

describe('hours in the language and region in use', () => {
  it.each([
    ['en-US', '12,500\u00a0h'],
    ['en-GB', '12,500\u00a0h'],
    ['en-FR', '12\u202f500\u00a0h'],
    ['fr-FR', '12\u202f500\u00a0h'],
    ['fr-CA', '12\u00a0500\u00a0h'],
    ['fr-US', '12,500\u00a0h'],
    ['es-ES', '12.500\u00a0h'],
    ['es-MX', '12,500\u00a0h'],
  ])('%s', (locale, expected) => {
    use(locale)
    expect(formatHours(12500)).toBe(expected)
  })

  it('writes both readings of a replacement and the total', () => {
    use('fr-FR')
    expect(interventionReadingsText({ hoursAt: 12500, meterStart: 0, hoursTotal: 12500 }, true))
      .toBe('12\u202f500\u00a0h → 0\u00a0h (total 12\u202f500\u00a0h)')
  })
})

describe('the numbers a rule writes in a sentence', () => {
  it('groups the hours used of an interval as the region does', () => {
    use('fr-FR')
    expect(hourBarOf({ hoursInterval: 20000, dueInHours: 7500 }, false)?.usedText).toContain('12\u202f500')
    use('es-ES')
    expect(hourBarOf({ hoursInterval: 20000, dueInHours: 7500 }, false)?.usedText).toContain('12.500')
    use('en-US')
    expect(hourBarOf({ hoursInterval: 20000, dueInHours: 7500 }, false)?.usedText).toBe('12,500 of 20,000\u00a0h used')
  })

  it('writes the last reading as every other hour reading', () => {
    expect(lastReadingHint({ minHours: 12500 })).toBe('Last reading: 12,500\u00a0h. The hour meter cannot go backwards.')
    use('fr-FR')
    expect(lastReadingHint({ minHours: 12500 })).toContain('12\u202f500\u00a0h')
  })
})
