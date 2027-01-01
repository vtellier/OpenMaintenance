// The tour of Home (doc/gui/dashboard.md, "Tour"): six steps shown over the
// real screen, the part concerned lit and the rest darkened, a card next to
// it explaining the step. Whether it was seen is remembered per browser;
// Settings → Show the tour plays it again. The component
// (components/Tour.tsx) renders the steps and finds their parts on the
// screen; this module holds the words, the parts each step can point at, the
// steps a tour shows, and the seen mark.

import { i18n } from '@lingui/core'
import { browserStorage } from '@/lib/browserStorage'
import type { PrefsStorage } from '@/lib/browserStorage'
import { formatNumber } from '@/lib/locale'

export const TOUR_SEEN_KEY = 'openmaintenance.tourSeen'

/** The parts of the screen a step can point at, as the `data-tour` keys the components carry. */
export const TOUR_TARGET = {
  doNextCard: 'do-next-card',
  doNext: 'do-next',
  setAsideButton: 'set-aside-button',
  comingUp: 'coming-up',
  logWork: 'log-work',
  searchBox: 'search-box',
  searchTab: 'search-tab',
  equipmentNav: 'equipment-nav',
} as const

export interface TourStep {
  /** The step's name in the code. */
  id: string
  title: () => string
  text: () => string
  /**
   * The parts this step can point at, most specific first: the first one on
   * the screen wins. A step whose part is not on the screen points at its
   * section instead; without that either, the step is left out.
   */
  targets: readonly string[]
}

/** The six steps of the tour, in their order (doc/gui/dashboard.md, "Tour"). */
export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'start',
    title: () => i18n._('Start here'),
    text: () => i18n._('The app follows the maintenance program of each equipment and puts the most urgent work first. Open a card to see what to do.'),
    targets: [TOUR_TARGET.doNextCard, TOUR_TARGET.doNext],
  },
  {
    id: 'set-aside',
    title: () => i18n._("Can't do it now?"),
    text: () => i18n._('Set it aside and say what it needs first: a professional, a part, the right moment or something else.'),
    targets: [TOUR_TARGET.setAsideButton, TOUR_TARGET.doNext],
  },
  {
    id: 'coming-up',
    title: () => i18n._('See what is coming'),
    text: () => i18n._('What the maintenance programs ask for in the next 3 months to a year. Tap a line to open the task.'),
    targets: [TOUR_TARGET.comingUp],
  },
  {
    id: 'log-work',
    title: () => i18n._('Log what you did'),
    text: () => i18n._('Tick everything you did, several tasks at once. The app works out the next dates.'),
    targets: [TOUR_TARGET.logWork],
  },
  {
    id: 'search',
    title: () => i18n._('Find anything'),
    text: () => i18n._('Names, descriptions, comments and documents. Try an oil grade or a part name.'),
    targets: [TOUR_TARGET.searchBox, TOUR_TARGET.searchTab],
  },
  {
    id: 'equipment',
    title: () => i18n._('All your equipment'),
    text: () => i18n._('Each one has its maintenance program, copied from the manual, with its photos, documents and history.'),
    targets: [TOUR_TARGET.equipmentNav],
  },
]

/**
 * The steps a tour shows, in their order: a step none of whose targets is on
 * the screen (`available` holds the keys that are) is left out.
 */
export function visibleTourSteps(available: ReadonlySet<string>): TourStep[] {
  return TOUR_STEPS.filter(step => step.targets.some(target => available.has(target)))
}

/** Where the tour is, as the card says it: "2 of 6". */
export function tourPositionText(index: number, count: number): string {
  return i18n._('{position} of {count}', { position: formatNumber(index + 1), count: formatNumber(count) })
}

/** The primary button's label: Next, and Done on the last step, which ends the tour. */
export function nextButtonLabel(last: boolean): string {
  return last ? i18n._('Done') : i18n._('Next')
}

/** Whether the tour was seen on this browser; false when it was not or the storage is unavailable. */
export function tourSeen(storage: PrefsStorage = browserStorage): boolean {
  try {
    return storage.getItem(TOUR_SEEN_KEY) === '1'
  } catch {
    return false
  }
}

/** Marks the tour as seen: ending or skipping it does this (doc/gui/dashboard.md, "Tour"). */
export function writeTourSeen(storage: PrefsStorage = browserStorage): void {
  try {
    storage.setItem(TOUR_SEEN_KEY, '1')
  } catch { /* storage unavailable: nothing is remembered */ }
}
