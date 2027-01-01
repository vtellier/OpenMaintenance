import { i18n } from '@lingui/core'
import { isDecommissioned } from '@/lib/decommissioning'
import type { DecommissionableEquipment } from '@/lib/decommissioning'
import { atMostHoursLeftText, counted, hoursLeftText, readingLineText } from '@/lib/durationText'
import { moreWithinHoursText, overdueByHoursInDoNextText, readingDueText, readingsDueText, showFewerText } from '@/lib/dueText'
import { formatHours } from '@/lib/format'
import { compareNames, formatNumber } from '@/lib/locale'
import { readingAge } from '@/lib/hourMeters'
import { noReadingText } from '@/lib/incomplete'
import type { EquipmentRow, TaskRow } from '@/lib/rows'
import { isHoursStale } from '@/lib/timestamp'

// The rows of Home's Hour meters block (doc/gui/dashboard.md, "Hour
// meters"): every equipment in service that tracks hours, its reading with
// its age, the hours left before its next work and the bar of that work's
// hours interval. The hours left are only as right as the last reading, so
// the block carries the reminder to read the meters again (hourMeters.ts).
// Pages only render what these rules give.

type MeterEquipment = Pick<EquipmentRow, 'id' | 'name' | 'tracksHours' | 'hours' | 'hoursUpdatedAt'> & DecommissionableEquipment

type HourTask = Pick<TaskRow, 'id' | 'equipmentId' | 'name' | 'hoursInterval' | 'dueStatus' | 'dueTrigger' | 'dueInHours' | 'setAside'>

/** How many rows show before "See N more" unfolds the others (doc/gui/dashboard.md, "Hour meters"). */
export const HOUR_METER_ROWS_SHOWN = 3

/** The due-soon window's maximum for hours (doc/data-model.md, "Due-soon window"). */
const DUE_SOON_MAX_HOURS = 10

/** The hours after the next work within which other tasks are counted: "and 2 more within 10 h". */
const MORE_WITHIN_HOURS = 10

/** The button under the first rows that unfolds the others, and folds them back. */
export function hourMetersSeeMoreText(rest: number, unfolded: boolean): string {
  return unfolded
    ? showFewerText()
    : i18n._('{count, plural, one {See {amount} more} other {See {amount} more}}', counted(rest))
}

/**
 * An equipment's reading and the age of it, as the parts of its line
 * (doc/gui/dashboard.md, "Hour meters"): the reading — "1,284 h", or "No
 * reading yet" in place of it while there is none —, and the age — ", read
 * 12 days ago", '' with no reading yet. The line is one message, so a
 * translation may put words `after` the age. The age alone takes the warning
 * color after 7 days, never the reading.
 */
export function readingLineParts(eq: Pick<EquipmentRow, 'tracksHours' | 'hours' | 'hoursUpdatedAt'>, now: Date = new Date()): { text: string; age: string; after?: string } {
  if (eq.hours == null) return { text: noReadingText(), age: '' }
  const [text, age, after] = readingLineText(formatHours(eq.hours), readingAge(eq, now)).split(/<\/?0>/)
  return after ? { text, age, after } : { text, age }
}

/** Whether the reading's age takes the warning color: older than 7 days (`hours_updated_at`). No reading, no age. */
export function readingAgeWarning(eq: Pick<EquipmentRow, 'hours' | 'hoursUpdatedAt'>, now: Date = new Date()): boolean {
  return eq.hours != null && isHoursStale(eq.hoursUpdatedAt, now)
}

/**
 * Whether the hours left are in the due-soon window (doc/data-model.md,
 * "Due-soon window"): above 0, and at most the smaller of 10 h and 20% of
 * the hours interval, not rounded. The bar and the hours left take the
 * warning color then; the due point itself is overdue, not due soon.
 */
export function hoursLeftInDueSoonWindow(dueInHours: number, hoursInterval: number): boolean {
  return dueInHours > 0 && dueInHours <= Math.min(DUE_SOON_MAX_HOURS, 0.2 * hoursInterval)
}

/** The bar of the next work. */
export interface HourBar {
  /** "59 of 100 h used" */
  usedText: string
  /** "41 h left", or "at most 41 h left" with a reading older than 7 days */
  leftText: string
  /** The bar's fill, 0 to 1; full means due. */
  fill: number
  /** The bar and the hours left take the warning color: the hours left are in the due-soon window. */
  warning: boolean
}

/**
 * The bar of the next work (doc/gui/dashboard.md, "Hour meters"): its hours
 * interval, the hours used on the left and the hours left on the right,
 * full when due. "At most" with a reading older than 7 days, as the
 * equipment may have run since. Null when the task has no hours left to
 * show: no bar.
 */
export function hourBarOf(task: Pick<TaskRow, 'hoursInterval' | 'dueInHours'>, readingStale: boolean): HourBar | null {
  if (task.hoursInterval == null || task.dueInHours == null) return null
  const left = Math.round(task.dueInHours)
  // A reading corrected below the task's hours baseline puts the due point
  // past the interval, so the hours left exceed it: the hours used never
  // go negative.
  const used = Math.max(0, task.hoursInterval - left)
  const fill = (task.hoursInterval - task.dueInHours) / task.hoursInterval
  return {
    usedText: i18n._('{used} of {interval} used', { used: formatNumber(used), interval: formatHours(task.hoursInterval) }),
    leftText: readingStale ? atMostHoursLeftText(left) : hoursLeftText(left),
    fill: Math.min(1, Math.max(0, fill)),
    warning: hoursLeftInDueSoonWindow(task.dueInHours, task.hoursInterval),
  }
}

type HourTaskWithId = HourTask & { id: number }

/**
 * The tasks that can stand behind a bar (doc/gui/dashboard.md, "Hour
 * meters"): they have an hours interval, are not overdue — the bar never
 * stands for an overdue task — are not set aside, and have hours left to
 * show (a reading and an hours baseline). A task counted in both months
 * and hours is one of them, even when it is on the timeline too.
 */
function barCandidates(tasks: readonly HourTask[]): HourTaskWithId[] {
  return tasks.filter((t): t is HourTaskWithId =>
    t.id != null && t.hoursInterval != null && t.dueStatus !== 'overdue' && t.setAside == null && t.dueInHours != null,
  )
}

/**
 * The next work of an equipment: the task with the fewest hours left
 * (`due_in_hours`) among those that can stand behind a bar; null when no
 * task has hours left to show, so the line has no bar.
 */
export function nextHourTask(tasks: readonly HourTask[]): HourTaskWithId | null {
  const candidates = barCandidates(tasks)
  if (candidates.length === 0) return null
  return [...candidates].sort(compareHoursLeft)[0]
}

function compareHoursLeft(a: HourTask, b: HourTask): number {
  return (a.dueInHours ?? 0) - (b.dueInHours ?? 0) || compareNames(a.name, b.name) || (a.id ?? 0) - (b.id ?? 0)
}

/**
 * How many other tasks come within 10 h after the next work (doc/gui/
 * dashboard.md, "Hour meters"): the same candidates, whose hours left are
 * at most 10 h more than the next work's. So a task due soon by its hours
 * is always the next work or counted here.
 */
export function othersWithinTenHours(tasks: readonly HourTask[], next: HourTask): number {
  const left = next.dueInHours ?? 0
  return barCandidates(tasks).filter(t => {
    if (t.id === next.id) return false
    const after = (t.dueInHours ?? 0) - left
    return after >= 0 && after <= MORE_WITHIN_HOURS
  }).length
}

/** The text under the bar: "and 2 more within 10 h", '' when no other task comes within 10 h after it. */
export function moreWithinText(count: number): string {
  return count === 0 ? '' : moreWithinHoursText(count, MORE_WITHIN_HOURS)
}

/**
 * How many of the equipment's tasks are overdue by hours and in Do next
 * (doc/gui/dashboard.md, "Hour meters"): overdue, driven by their hours
 * (`due_trigger`), and not set aside — Do next holds only what is not set
 * aside.
 */
export function overdueByHoursCount(tasks: readonly HourTask[]): number {
  return tasks.filter(t => t.dueStatus === 'overdue' && t.dueTrigger === 'hours' && t.setAside == null).length
}

/** "2 overdue by hours, in Do next", '' when none. */
export function overdueByHoursText(count: number): string {
  return count === 0 ? '' : overdueByHoursInDoNextText(count)
}

/** The next work of a row, with its bar. */
export interface HourMeterNextWork extends HourBar {
  /** The task's id, to open its page. */
  taskId: number
  name: string
  /** "and 2 more within 10 h", '' when no other task comes within 10 h after it. */
  moreText: string
}

/** One equipment's line in the block. */
export interface HourMeterRow {
  /** The equipment's id, to open its page. */
  equipmentId: number
  name: string
  /** The reading: "1,284 h", or "No reading yet". */
  readingText: string
  /** The age that follows the reading: ", read 12 days ago", '' with no reading yet. It alone takes the warning color. */
  readingAge: string
  /** What a translation puts after the age, if anything. */
  readingAfter?: string
  /** The reading's age takes the warning color after 7 days. */
  readingWarning: boolean
  /** The next work and its bar; null when no task has hours left to show: no bar. */
  next: HourMeterNextWork | null
  /** "2 overdue by hours, in Do next", '' when none. */
  overdueText: string
}

/**
 * The rows of the Hour meters block (doc/gui/dashboard.md, "Hour meters"):
 * every equipment in service that tracks hours, whether its reading is old
 * or not — empty when there is none, and the section is left out. The
 * fewest hours left first, then those with no hours left to show, by name.
 * An equipment with no reading yet has no bar.
 */
export function hourMeterRows(equipments: readonly MeterEquipment[], tasks: readonly HourTask[], now: Date = new Date()): HourMeterRow[] {
  const covered = equipments.filter((eq): eq is MeterEquipment & { id: number } => eq.id != null && eq.tracksHours === true && !isDecommissioned(eq))
  const withNext = covered.map(eq => {
    const own = tasks.filter(t => t.equipmentId === eq.id)
    // No reading yet: no bar, whatever the tasks carry.
    return { eq, own, next: eq.hours == null ? null : nextHourTask(own) }
  })
  withNext.sort((a, b) => {
    const aLeft = a.next?.dueInHours ?? null
    const bLeft = b.next?.dueInHours ?? null
    if (aLeft != null && bLeft != null) {
      return aLeft - bLeft || compareNames(a.eq.name, b.eq.name) || a.eq.id - b.eq.id
    }
    if (aLeft != null) return -1
    if (bLeft != null) return 1
    return compareNames(a.eq.name, b.eq.name) || a.eq.id - b.eq.id
  })
  return withNext.map(({ eq, own, next }) => {
    const stale = eq.hours != null && isHoursStale(eq.hoursUpdatedAt, now)
    const bar = next == null ? null : hourBarOf(next, stale)
    const reading = readingLineParts(eq, now)
    return {
      equipmentId: eq.id,
      name: eq.name ?? '',
      readingText: reading.text,
      readingAge: reading.age,
      readingAfter: reading.after,
      readingWarning: readingAgeWarning(eq, now),
      next:
        next == null || bar == null
          ? null
          : { taskId: next.id, name: next.name ?? '', ...bar, moreText: moreWithinText(othersWithinTenHours(own, next)) },
      overdueText: overdueByHoursText(overdueByHoursCount(own)),
    }
  })
}

/**
 * The reminder line at the top of the section (doc/gui/dashboard.md, "Hour
 * meters"): "Main engine is due for a reading. If it has run since, fewer
 * hours are left than shown.", or "2 are due for a reading. If they have run
 * since, fewer hours are left than shown.". The second sentence only when one
 * of the due equipments shows hours left — a bar; with none, the first
 * sentence alone.
 */
export function reminderLineText(due: readonly Pick<EquipmentRow, 'id' | 'name'>[], rows: readonly HourMeterRow[]): string {
  const dueIds = new Set(due.map(eq => eq.id))
  const hoursLeftShown = rows.some(row => dueIds.has(row.equipmentId) && row.next != null)
  return due.length === 1
    ? readingDueText(due[0]?.name ?? '', hoursLeftShown)
    : readingsDueText(due.length, hoursLeftShown)
}

/**
 * Every equipment of the section, in the rows' order: what the Update button
 * opens the form for when nothing is due (doc/gui/dashboard.md, "Hour
 * meters"). A row whose equipment the list did not give is dropped.
 */
export function sectionMeterEquipments(equipments: readonly EquipmentRow[], rows: readonly HourMeterRow[]): EquipmentRow[] {
  return rows
    .map(row => equipments.find(eq => eq.id === row.equipmentId))
    .filter((eq): eq is EquipmentRow => eq != null)
}
