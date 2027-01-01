// What Home's Coming up timeline remembers per browser (doc/gui/dashboard.md,
// "Coming up"): the period and whether the late tasks show. When the storage
// is unavailable or holds something unreadable, the timeline starts as it does
// the first time: 3 months, and the late tasks shown on a computer, hidden on
// a phone.

import { i18n } from '@lingui/core'
import { browserStorage } from '@/lib/browserStorage'
import type { PrefsStorage } from '@/lib/browserStorage'
import type { ComingUpPeriod } from '@/lib/comingUp'

export const COMING_UP_PERIOD_KEY = 'openmaintenance.home.comingUpPeriod'
export const COMING_UP_SHOW_LATE_KEY = 'openmaintenance.home.comingUpShowLate'

/** The periods the timeline offers, with their buttons' labels. It starts on 3 months. */
export const COMING_UP_PERIODS: { value: ComingUpPeriod; label: () => string }[] = [
  { value: 3, label: () => i18n._('3 months') },
  { value: 6, label: () => i18n._('6 months') },
  { value: 12, label: () => i18n._('1 year') },
]

/** The kept period: 3 months unless 6 or 12 months is kept. */
export function readComingUpPeriod(storage: PrefsStorage = browserStorage): ComingUpPeriod {
  try {
    const kept = Number(storage.getItem(COMING_UP_PERIOD_KEY))
    return kept === 6 || kept === 12 ? kept : 3
  } catch {
    return 3
  }
}

export function writeComingUpPeriod(period: ComingUpPeriod, storage: PrefsStorage = browserStorage): void {
  try {
    storage.setItem(COMING_UP_PERIOD_KEY, String(period))
  } catch { /* storage unavailable: the choice lasts for this page only */ }
}

/** Whether the late tasks show: the kept choice, or null when the browser kept none. */
export function readShowLate(storage: PrefsStorage = browserStorage): boolean | null {
  try {
    const kept = storage.getItem(COMING_UP_SHOW_LATE_KEY)
    return kept === 'true' ? true : kept === 'false' ? false : null
  } catch {
    return null
  }
}

export function writeShowLate(show: boolean, storage: PrefsStorage = browserStorage): void {
  try {
    storage.setItem(COMING_UP_SHOW_LATE_KEY, String(show))
  } catch { /* storage unavailable: the choice lasts for this page only */ }
}

/**
 * The late tasks shown when the browser kept no choice: checked on a
 * computer, unchecked on a phone (doc/gui/dashboard.md, "Coming up").
 */
export function showLateOrDefault(kept: boolean | null, isPhone: boolean): boolean {
  return kept ?? !isPhone
}
