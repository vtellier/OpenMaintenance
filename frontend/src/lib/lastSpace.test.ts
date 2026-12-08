import { describe, expect, it } from 'vitest'
import { LAST_SPACE_KEY, readLastSpace, writeLastSpace } from '@/lib/lastSpace'
import type { PrefsStorage } from '@/lib/equipmentsListPrefs'

// The last space used on this device (doc/gui/spaces.md, "Remembered on this device").

function fakeStorage(initial: Record<string, string> = {}): PrefsStorage & { data: Record<string, string> } {
  const data = { ...initial }
  return {
    data,
    getItem: key => data[key] ?? null,
    setItem: (key, value) => { data[key] = value },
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
  it('lets a storage that refuses access pass: nothing is remembered', () => {
    const refusing: PrefsStorage = {
      getItem: () => { throw new Error('denied') },
      setItem: () => { throw new Error('denied') },
    }
    expect(readLastSpace(refusing)).toBeNull()
    expect(() => writeLastSpace('our-boat', refusing)).not.toThrow()
  })
})
