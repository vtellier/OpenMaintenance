import { describe, expect, it } from 'vitest'
import { clearLastSpace, LAST_SPACE_KEY, readLastSpace, writeLastSpace } from '@/lib/lastSpace'
import type { PrefsStorage } from '@/lib/equipmentsListPrefs'

// The last space used on this device (doc/gui/spaces.md, "Remembered on this device").

function fakeStorage(initial: Record<string, string> = {}): PrefsStorage & { data: Record<string, string> } {
  const data = { ...initial }
  return {
    data,
    getItem: key => data[key] ?? null,
    setItem: (key, value) => { data[key] = value },
    removeItem: key => { delete data[key] },
  }
}

describe('lastSpace', () => {
  it('is kept under openmaintenance.lastSpace', () => {
    expect(LAST_SPACE_KEY).toBe('openmaintenance.lastSpace')
  })
  it('is null until a space page opened', () => {
    expect(readLastSpace(fakeStorage())).toBeNull()
  })
  it('reads what was written', () => {
    const storage = fakeStorage()
    writeLastSpace('our-boat', storage)
    expect(storage.data[LAST_SPACE_KEY]).toBe('our-boat')
    expect(readLastSpace(storage)).toBe('our-boat')
  })
  it('is forgotten once cleared, as when the account signs out', () => {
    const storage = fakeStorage()
    writeLastSpace('our-boat', storage)
    clearLastSpace(storage)
    expect(readLastSpace(storage)).toBeNull()
  })
  it('lets a storage that refuses access pass: nothing is remembered', () => {
    const refusing: PrefsStorage = {
      getItem: () => { throw new Error('denied') },
      setItem: () => { throw new Error('denied') },
      removeItem: () => { throw new Error('denied') },
    }
    expect(readLastSpace(refusing)).toBeNull()
    expect(() => clearLastSpace(refusing)).not.toThrow()
    expect(() => writeLastSpace('our-boat', refusing)).not.toThrow()
  })
})
