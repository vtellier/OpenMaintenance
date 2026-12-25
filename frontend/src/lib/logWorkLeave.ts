import { isDirty } from '@/lib/formDialog'
import type { LogWorkDetailsValues } from '@/lib/logWorkStep2'

// The rule of leaving the Log work page (doc/gui/interventions.md, "Saving":
// "Leaving with something filled in asks first"). Pages only render it.

/** What the page holds that leaving would drop: the ticks, the texts and the photos. */
export interface LogWorkDraft {
  /** The ticked tasks. */
  ticked: ReadonlySet<number>
  /** The one-off repair's text. */
  oneOffText: string
  /** The filter's text. */
  filter: string
  /** The photos picked. */
  photoCount: number
  /** Step 2's values. */
  details: LogWorkDetailsValues
}

/**
 * Whether leaving would drop something filled in, comparing what the page
 * holds now with what it opened with: a tick made or undone, a one-off
 * repair typed, a filter entered, a photo picked, or a detail changed from
 * the values step 2 opened with. What an address preset (`?task=`,
 * `?equipment=`) starts with is not the user's doing and asks nothing: the
 * initial draft carries it.
 */
export function logWorkUnsaved(initial: LogWorkDraft, current: LogWorkDraft): boolean {
  if (current.photoCount !== initial.photoCount) return true
  if (current.oneOffText.trim() !== initial.oneOffText.trim()) return true
  if (current.filter !== initial.filter) return true
  if (!sameIds(current.ticked, initial.ticked)) return true
  return isDirty(initial.details, current.details)
}

function sameIds(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
  if (a.size !== b.size) return false
  for (const id of a) if (!b.has(id)) return false
  return true
}
