import { i18n } from '@lingui/core'
import { counted } from '@/lib/durationText'
import type { CalendarDate } from '@/lib/calendar-date'
import { today } from '@/lib/calendar-date'
import { formatHours } from '@/lib/format'
import { replacementAfter } from '@/lib/meterReplacement'
import type { EquipmentRow, InterventionRow, TaskRow } from '@/lib/rows'

// The rules of Log work's step 2, details (doc/gui/interventions.md, "Step 2:
// details"): the jobs and their equipments, the date, one hour-meter field per
// equipment with its warnings, the new expiry dates, a comment per job and one
// for all, and when the Save button can be pressed. Pages only render them.

/** A job of step 2: a ticked task, or the one-off repair. */
export type LogWorkJob =
  | { kind: 'task', task: TaskRow }
  | { kind: 'one-off', label: string, equipmentId: number | null }

/** The key that holds a job's own comment: its task's id, or the one-off repair's own. */
export function jobKey(job: LogWorkJob): string {
  return job.kind === 'task' ? `task-${job.task.id}` : 'one-off'
}

/** The equipment a job is on. */
export function jobEquipmentId(job: LogWorkJob): number | null {
  return (job.kind === 'task' ? job.task.equipmentId : job.equipmentId) ?? null
}

/**
 * The jobs of step 2, in the order they were ticked, the one-off repair last
 * when its text is not blank. A ticked id the space no longer has is left
 * out, as on step 1's count (doc/gui/interventions.md, "Step 2: details", 1).
 */
export function step2Jobs(ticked: ReadonlySet<number>, tasks: TaskRow[], oneOffText: string, oneOffEquipmentId: number | null): LogWorkJob[] {
  const byId = new Map(tasks.map(t => [t.id, t]))
  const jobs: LogWorkJob[] = []
  for (const id of ticked) {
    const task = byId.get(id)
    if (task != null) jobs.push({ kind: 'task', task })
  }
  const label = oneOffText.trim()
  if (label !== '') jobs.push({ kind: 'one-off', label, equipmentId: oneOffEquipmentId })
  return jobs
}

/**
 * One hour-meter field per equipment among the jobs that tracks hours, once
 * each, in the order the jobs first name it (doc/gui/interventions.md,
 * "Step 2: details", 3).
 */
export function hourMeterEquipments(jobs: LogWorkJob[], equipments: EquipmentRow[]): EquipmentRow[] {
  const byId = new Map(equipments.map(e => [e.id, e]))
  const seen = new Set<number>()
  const meters: EquipmentRow[] = []
  for (const job of jobs) {
    const id = jobEquipmentId(job)
    if (id == null || seen.has(id)) continue
    const eq = byId.get(id)
    if (eq != null && eq.tracksHours === true) {
      seen.add(id)
      meters.push(eq)
    }
  }
  return meters
}

/**
 * The expiry tasks among the jobs: each one's new expiry date is required
 * (doc/gui/interventions.md, "Step 2: details", 4). A one-off repair never is.
 */
export function expiryTasksOf(jobs: LogWorkJob[]): TaskRow[] {
  return jobs.flatMap(job => (job.kind === 'task' && job.task.kind === 'expiry' ? [job.task] : []))
}

/**
 * The warning under an hour-meter field when the reading entered is lower
 * than the equipment's current one: the save stays allowed, and the
 * equipment keeps its reading (doc/gui/interventions.md, "Step 2: details",
 * 3). Only for a date in the current counter period: a reading of a counter
 * replaced since is not compared with today's. Null when there is nothing
 * to warn about.
 */
export function lowerReadingWarning(
  value: number | null,
  current: number | null,
  date: CalendarDate | '',
  equipmentId: number | null,
  interventions: InterventionRow[],
): string | null {
  if (value == null || current == null || value >= current) return null
  if (replacementAfter(interventions, equipmentId, date)) return null
  return i18n._('Lower than the current {hours}. The equipment keeps its reading.', { hours: formatHours(current) })
}

/**
 * The hint under an hour-meter field when the date was moved to the past and
 * the prefilled reading was not touched: it is today's reading, and the user
 * should check what the counter showed that day (doc/gui/interventions.md,
 * "Step 2: details", 3). Null when the date is today or later, the field was
 * edited, or the equipment has no reading to prefill.
 */
export function pastReadingHint(date: CalendarDate | '', touched: boolean, prefill: number | null, now: CalendarDate = today()): string | null {
  if (prefill == null || touched || date === '' || date >= now) return null
  return i18n._("This is today's reading. What did it show that day?")
}

/** The values of step 2's form, held by the page so that going back to step 1 loses nothing. */
export interface LogWorkDetailsValues {
  /** The date of every job; '' while empty. */
  date: CalendarDate | ''
  /**
   * The readings the user has entered, per equipment id. An equipment absent
   * from it keeps its prefilled reading, untouched; a present null is a
   * field the user cleared, which logs no reading.
   */
  hours: Record<number, number | null>
  /** The new expiry dates entered, per expiry task id; '' while empty. */
  expiryDates: Record<number, CalendarDate | ''>
  /** Each job's own comment, by jobKey. */
  jobComments: Record<string, string>
  /** The job comment boxes opened, by jobKey. */
  openComments: Record<string, boolean>
  /** The comment common to every job. */
  comment: string
  place: string
  doneBy: string
}

/** The form's starting values: today's date, everything else empty. */
export function initialDetailsValues(now: CalendarDate = today()): LogWorkDetailsValues {
  return { date: now, hours: {}, expiryDates: {}, jobComments: {}, openComments: {}, comment: '', place: '', doneBy: '' }
}

/**
 * Whether the Save button can be pressed: the date is filled and not after
 * today, and every expiry task among the jobs has its new expiry date, any
 * date past included (doc/gui/interventions.md, "Step 2: details", 8). The
 * hour-meter fields are optional: an empty one logs no reading.
 */
export function canSaveDetails(
  values: Pick<LogWorkDetailsValues, 'date' | 'expiryDates'>,
  expiryTasks: TaskRow[],
  now: CalendarDate = today(),
): boolean {
  if (values.date === '' || values.date > now) return false
  return expiryTasks.every(t => t.id != null && (values.expiryDates[t.id] ?? '') !== '')
}

/** The Save button's text: the count of jobs. */
export function saveLabel(count: number): string {
  return i18n._('{count, plural, one {Save {amount} job} other {Save {amount} jobs}}', counted(count))
}

/** The common comment's label: for all jobs when there is more than one. */
export function commonCommentLabel(count: number): string {
  return count > 1 ? i18n._('Comment for all jobs') : i18n._('Comment')
}

/** Whether each job offers its own comment: with more than one job (doc/gui/interventions.md, "Step 2: details", 1). */
export function showsOwnComments(count: number): boolean {
  return count > 1
}

/** Whether the note about what every job gets shows: with more than one job (doc/gui/interventions.md, "Step 2: details", 7). */
export function showsSharedNote(count: number): boolean {
  return count > 1
}
