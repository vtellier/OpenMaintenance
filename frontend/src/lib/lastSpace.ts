// The slug of the last space whose page opened on this device, which `/`
// opens (doc/gui/spaces.md, "Remembered on this device"). When the storage is
// unavailable nothing is remembered, and `/` opens the account's first space.

import { browserStorage } from '@/lib/browserStorage'
import type { PrefsStorage } from '@/lib/browserStorage'

export const LAST_SPACE_KEY = 'openmaintenance.lastSpace'

/** The slug remembered, or null. Whether it is still one of the account's spaces is for the caller to check. */
export function readLastSpace(storage: PrefsStorage = browserStorage): string | null {
  try {
    return storage.getItem(LAST_SPACE_KEY)
  } catch {
    return null
  }
}

export function writeLastSpace(slug: string, storage: PrefsStorage = browserStorage): void {
  try {
    storage.setItem(LAST_SPACE_KEY, slug)
  } catch { /* storage unavailable: nothing is remembered */ }
}

/** Forgets the slug: on signing out, the next account on this device does not inherit it. */
export function clearLastSpace(storage: PrefsStorage = browserStorage): void {
  try {
    storage.removeItem(LAST_SPACE_KEY)
  } catch { /* storage unavailable: nothing was remembered */ }
}
