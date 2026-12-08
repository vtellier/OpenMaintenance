// The slug of the last space whose page opened on this device, which `/`
// opens (doc/gui/spaces.md, "Remembered on this device"). When the storage is
// unavailable nothing is remembered, and `/` opens the account's first space.

import { browserStorage } from '@/lib/equipmentsListPrefs'
import type { PrefsStorage } from '@/lib/equipmentsListPrefs'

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
