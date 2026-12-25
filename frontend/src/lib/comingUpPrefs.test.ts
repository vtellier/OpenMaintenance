import { describe, expect, it } from 'vitest'
import {
  COMING_UP_PERIODS, COMING_UP_PERIOD_KEY, COMING_UP_SHOW_LATE_KEY, readComingUpPeriod, readShowLate,
  showLateOrDefault, writeComingUpPeriod, writeShowLate,
} from '@/lib/comingUpPrefs'
import type { PrefsStorage } from '@/lib/browserStorage'

// What Home's Coming up timeline remembers per browser (doc/gui/dashboard.md,
// "Coming up"): the period and whether the late tasks show.

function fakeStorage(items: Record<string, string> = {}): PrefsStorage & { items: Record<string, string> } {
  return {
    items,
    getItem: key => (key in items ? items[key] : null),
    setItem: (key, value) => { items[key] = value },
    removeItem: key => { delete items[key] },
  }
}

// A browser that refuses access to its storage (private mode, blocked site data).
const refusingStorage: PrefsStorage = {
  getItem: () => { throw new Error('SecurityError') },
  setItem: () => { throw new Error('QuotaExceededError') },
  removeItem: () => { throw new Error('SecurityError') },
}

describe('COMING_UP_PERIODS', () => {
  it('offers 3 months, 6 months and 1 year, and starts on 3 months', () => {
    expect(COMING_UP_PERIODS).toEqual([
      { value: 3, label: '3 months' },
      { value: 6, label: '6 months' },
      { value: 12, label: '1 year' },
    ])
  })
})

describe('readComingUpPeriod', () => {
  it('starts on 3 months when the browser kept nothing', () => {
    expect(readComingUpPeriod(fakeStorage())).toBe(3)
  })

  it('reads back the kept period', () => {
    expect(readComingUpPeriod(fakeStorage({ [COMING_UP_PERIOD_KEY]: '6' }))).toBe(6)
    expect(readComingUpPeriod(fakeStorage({ [COMING_UP_PERIOD_KEY]: '12' }))).toBe(12)
    expect(readComingUpPeriod(fakeStorage({ [COMING_UP_PERIOD_KEY]: '3' }))).toBe(3)
  })

  it('falls back to 3 months for anything unreadable', () => {
    for (const kept of ['abc', '7', '0', 'null', '6.5', '']) {
      expect(readComingUpPeriod(fakeStorage({ [COMING_UP_PERIOD_KEY]: kept }))).toBe(3)
    }
    expect(readComingUpPeriod(refusingStorage)).toBe(3)
  })
})

describe('writeComingUpPeriod', () => {
  it('keeps the choice where a read finds it', () => {
    const storage = fakeStorage()
    writeComingUpPeriod(12, storage)
    expect(storage.items[COMING_UP_PERIOD_KEY]).toBe('12')
    expect(readComingUpPeriod(storage)).toBe(12)
  })

  it('does not throw when the storage refuses', () => {
    expect(() => writeComingUpPeriod(6, refusingStorage)).not.toThrow()
  })
})

describe('readShowLate', () => {
  it('answers null when the browser kept no choice', () => {
    expect(readShowLate(fakeStorage())).toBeNull()
  })

  it('reads back the kept choice', () => {
    expect(readShowLate(fakeStorage({ [COMING_UP_SHOW_LATE_KEY]: 'true' }))).toBe(true)
    expect(readShowLate(fakeStorage({ [COMING_UP_SHOW_LATE_KEY]: 'false' }))).toBe(false)
  })

  it('answers null for anything unreadable', () => {
    for (const kept of ['yes', '1', 'null', '']) {
      expect(readShowLate(fakeStorage({ [COMING_UP_SHOW_LATE_KEY]: kept }))).toBeNull()
    }
    expect(readShowLate(refusingStorage)).toBeNull()
  })
})

describe('writeShowLate', () => {
  it('keeps the choice where a read finds it', () => {
    const storage = fakeStorage()
    writeShowLate(false, storage)
    expect(storage.items[COMING_UP_SHOW_LATE_KEY]).toBe('false')
    expect(readShowLate(storage)).toBe(false)
  })

  it('does not throw when the storage refuses', () => {
    expect(() => writeShowLate(true, refusingStorage)).not.toThrow()
  })
})

describe('showLateOrDefault', () => {
  it('lets the kept choice win, on a computer and on a phone alike', () => {
    expect(showLateOrDefault(true, false)).toBe(true)
    expect(showLateOrDefault(true, true)).toBe(true)
    expect(showLateOrDefault(false, false)).toBe(false)
    expect(showLateOrDefault(false, true)).toBe(false)
  })

  it('starts checked on a computer and unchecked on a phone when nothing is kept', () => {
    expect(showLateOrDefault(null, false)).toBe(true)
    expect(showLateOrDefault(null, true)).toBe(false)
  })
})
