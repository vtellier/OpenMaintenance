import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { ResponseError } from '@generated/api/runtime'
import { formatFileSize, formatHours, interventionReadingsText, responseOf, serverUnreachableMessage } from '@/lib/format'

describe('formatFileSize', () => {
  it('returns an empty string when the size is unknown', () => {
    expect(formatFileSize(undefined)).toBe('')
  })

  it('shows bytes below 1 KB', () => {
    expect(formatFileSize(0)).toBe('0\u00a0B')
    expect(formatFileSize(1023)).toBe('1,023\u00a0B')
  })

  it('shows one decimal below 10 KB and whole kilobytes above', () => {
    expect(formatFileSize(1024)).toBe('1.0\u00a0KB')
    expect(formatFileSize(1536)).toBe('1.5\u00a0KB')
    expect(formatFileSize(10 * 1024)).toBe('10\u00a0KB')
    expect(formatFileSize(500 * 1024)).toBe('500\u00a0KB')
  })

  it('shows one decimal below 10 MB and whole megabytes above', () => {
    expect(formatFileSize(1024 * 1024)).toBe('1.0\u00a0MB')
    expect(formatFileSize(5.5 * 1024 * 1024)).toBe('5.5\u00a0MB')
    expect(formatFileSize(25 * 1024 * 1024)).toBe('25\u00a0MB')
  })

  it('shows a size that rounds to 1024 KB as 1.0 MB', () => {
    // 1 048 575 B is 1023.999 KB: rounding reaches the unit boundary.
    expect(formatFileSize(1048575)).toBe('1.0\u00a0MB')
  })

  it('shows whole units when rounding carries the size to 10', () => {
    // 10 239 B is 9.999 KB, and 10 MiB - 1 KiB is 9.999 MB.
    expect(formatFileSize(10239)).toBe('10\u00a0KB')
    expect(formatFileSize(10 * 1024 * 1024 - 1024)).toBe('10\u00a0MB')
  })
})

describe('formatHours', () => {
  it('returns an empty string when the hours are unknown', () => {
    expect(formatHours(null)).toBe('')
    expect(formatHours(undefined)).toBe('')
  })

  it('rounds to whole hours', () => {
    expect(formatHours(0)).toBe('0\u00a0h')
    expect(formatHours(12.4)).toBe('12\u00a0h')
    expect(formatHours(12.5)).toBe('13\u00a0h')
  })

  it("groups thousands with the region's separator", () => {
    expect(formatHours(1234.6)).toBe('1,235\u00a0h')
  })
})

describe('interventionReadingsText: the reading of a row', () => {
  const h = (n: number) => `${new Intl.NumberFormat('en-US').format(n)}\u00a0h`

  it('is empty with no reading', () => {
    expect(interventionReadingsText({})).toBe('')
    expect(interventionReadingsText({ hoursAt: null })).toBe('')
  })

  it('reads a single reading', () => {
    expect(interventionReadingsText({ hoursAt: 2 })).toBe(h(2))
  })

  it('reads an hour-meter replacement as its two readings: "1,434 h → 0 h"', () => {
    expect(interventionReadingsText({ hoursAt: 1434, meterStart: 0 })).toBe(`${h(1434)} → ${h(0)}`)
  })

  it('adds the total hours for an equipment with a replacement: "2 h (total 1,436 h)"', () => {
    expect(interventionReadingsText({ hoursAt: 2, hoursTotal: 1436 }, true)).toBe(`${h(2)} (total ${h(1436)})`)
    expect(interventionReadingsText({ hoursAt: 1434, meterStart: 0, hoursTotal: 1434 }, true))
      .toBe(`${h(1434)} → ${h(0)} (total ${h(1434)})`)
  })

  it('leaves the total out unless asked, or when the server gives none', () => {
    expect(interventionReadingsText({ hoursAt: 2, hoursTotal: 1436 })).toBe(h(2))
    expect(interventionReadingsText({ hoursAt: 2 }, true)).toBe(h(2))
  })
})

describe('the readings with the total are one message', () => {
  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: { '{readings} (total {hours})': '{readings} (au total {hours})' } })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('resolves in the language in use', () => {
    expect(interventionReadingsText({ hoursAt: 2, hoursTotal: 1436 }, true)).toBe(`${formatHours(2)} (au total ${formatHours(1436)})`)
  })
})

describe('responseOf', () => {
  it('is the answer an error of the generated client carries', () => {
    const response = new Response('{}', { status: 500 })
    expect(responseOf(new ResponseError(response))).toBe(response)
  })

  it('is null when there was no answer', () => {
    expect(responseOf(new TypeError('Failed to fetch'))).toBeNull()
    expect(responseOf(null)).toBeNull()
    expect(responseOf({ response: 'text' })).toBeNull()
  })
})

describe('serverUnreachableMessage', () => {
  it('says the OpenMaintenance server could not be reached', () => {
    expect(serverUnreachableMessage()).toBe('⚠ Could not reach the OpenMaintenance server.')
  })
})
