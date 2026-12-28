import type { CalendarDate } from '@/lib/calendar-date'
import { detectLocale, formatCalendarDate } from '@/lib/locale'
import { interventionReadingsText } from '@/lib/format'
import { backHref } from '@/lib/navigation'
import { taskBackLabel } from '@/lib/taskPage'
import type { InterventionRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'

// The rules of the past-work page (doc/gui/history.md, "Past-work page").
// Pages only render them.

/** What a failed load of the past-work page says, with Try again (doc/gui/design.md, "Layout"). */
export const PAST_WORK_LOAD_ERROR = 'Could not load the job. Try again.'

/**
 * The line under the title: "Done on 24 Apr", with the year when it is not
 * the current one, and " · one-off repair" on a one-off repair
 * (doc/gui/history.md, "Past-work page").
 */
export function doneOnText(inv: { taskId?: number | null, date?: CalendarDate | null }, now: Date = new Date()): string {
  const done = 'Done on ' + formatCalendarDate(inv.date, now, detectLocale())
  return inv.taskId == null ? done + ' · one-off repair' : done
}

/** One fact of the past-work page: its label and its value. */
export interface PastWorkFact {
  label: string
  value: string
}

/**
 * The facts of the past-work page, each only when it has a value, in the
 * spec's order: Equipment, Hour meter (with the total, as in the list, when
 * the equipment has an hour-meter replacement), Place, Done by, New expiry
 * date (doc/gui/history.md, "Past-work page").
 */
export function pastWorkFacts(
  inv: Pick<InterventionRow, 'hoursAt' | 'meterStart' | 'hoursTotal' | 'location' | 'performedBy' | 'expiryDate'>,
  equipmentName: string | null | undefined,
  withTotal: boolean,
  now: Date = new Date(),
): PastWorkFact[] {
  const facts: PastWorkFact[] = []
  if (equipmentName) facts.push({ label: 'Equipment', value: equipmentName })
  const reading = interventionReadingsText(inv, withTotal)
  if (reading !== '') facts.push({ label: 'Hour meter', value: reading })
  if (inv.location) facts.push({ label: 'Place', value: inv.location })
  if (inv.performedBy) facts.push({ label: 'Done by', value: inv.performedBy })
  if (inv.expiryDate) facts.push({ label: 'New expiry date', value: formatCalendarDate(inv.expiryDate, now, detectLocale()) })
  return facts
}

/** The address of an intervention's past-work page (doc/gui/history.md). */
export function pastWorkHref(slug: string, id: number): string {
  return spacePath(slug, '/history/' + id)
}

/**
 * Where Back on the past-work page leads (doc/gui/history.md, "Past-work
 * page"; navigation.md, "Pages below a section"): the page it was opened
 * from when that was in the app, otherwise History, the page above it.
 */
export function pastWorkBackHref(slug: string, referrer: string, origin: string): string {
  return backHref(referrer, origin, spacePath(slug, '/history'))
}

/**
 * The name Back on the past-work page gives where it leads (navigation.md,
 * "Pages below a section", as taskBackLabel does): the task's name when it
 * leads to the job's task page, the equipment's name when it leads to its
 * page, and the section's name otherwise.
 */
export function pastWorkBackLabel(
  href: string,
  taskHref: string | null,
  taskName: string | null,
  equipmentHref: string,
  equipmentName: string,
): string {
  const path = href.split(/[?#]/)[0]
  if (taskHref != null && taskName != null && path === taskHref.split(/[?#]/)[0]) return taskName
  return taskBackLabel(href, equipmentHref, equipmentName)
}
