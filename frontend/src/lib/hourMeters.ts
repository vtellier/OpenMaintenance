import type { EquipmentHoursInput } from '@generated/api/models/EquipmentHoursInput'
import { isDecommissioned } from '@/lib/decommissioning'
import type { DecommissionableEquipment } from '@/lib/decommissioning'
import { doNextTasks } from '@/lib/doNext'
import { extractErrorMessage } from '@/lib/format'
import { asksMeterNow } from '@/lib/giveDates'
import { readingFromInput } from '@/lib/hoursForm'
import { hasNoReading } from '@/lib/incomplete'
import type { ReadingField, ReadingNow } from '@/lib/readingChanged'
import type { EquipmentRow, TaskRow } from '@/lib/rows'
import { isHoursStale } from '@/lib/timestamp'

// The meters Home's Hour meters block reminds about, and the block's form,
// Read the hour meters (doc/gui/dashboard.md, "Hour meters"): the equipments
// due for a reading, and one form for all of them. Work counted in hours is
// only as right as the last reading. Pages only render what these rules give.

type MeterEquipment = Pick<EquipmentRow, 'id' | 'name' | 'tracksHours' | 'hours' | 'hoursUpdatedAt'> & DecommissionableEquipment

const MS_PER_DAY = 24 * 60 * 60 * 1000

/**
 * The equipments the block reminds about (doc/gui/dashboard.md, "Hour
 * meters"): each hour-tracked equipment in service whose reading is older
 * than 7 days, oldest first. One with no reading yet comes before the others,
 * unless one of its tasks needs the reading — the Tasks that may be overdue
 * block above then covers it, with its form's Hour meter now field. A
 * decommissioned equipment is left out: its freshness no longer matters.
 */
export function hourMetersDue<E extends MeterEquipment>(equipments: E[], tasks: readonly TaskRow[], now: Date = new Date()): E[] {
  return equipments
    .filter(eq => eq.tracksHours === true && !isDecommissioned(eq))
    .filter(eq => hasNoReading(eq) ? !(eq.id != null && asksMeterNow(tasks, eq.id)) : isHoursStale(eq.hoursUpdatedAt, now))
    .sort((a, b) => Number(hasNoReading(b)) - Number(hasNoReading(a)) || updatedTime(a) - updatedTime(b))
}

/**
 * The age of an equipment's reading in words: "no reading yet", "today",
 * "1 day ago", "41 days ago", and in months past 60 days, "3 months ago"
 * (doc/gui/design.md, "Dates and numbers", as relativeTime reads it).
 */
export function readingAgeText(eq: Pick<EquipmentRow, 'tracksHours' | 'hours' | 'hoursUpdatedAt'>, now: Date = new Date()): string {
  if (hasNoReading(eq)) return 'no reading yet'
  const then = eq.hoursUpdatedAt == null ? NaN : new Date(eq.hoursUpdatedAt).getTime()
  const days = Number.isFinite(then) ? Math.max(0, Math.floor((now.getTime() - then) / MS_PER_DAY)) : 0
  if (days === 0) return 'today'
  if (days === 1) return '1 day ago'
  if (days <= 60) return `${days} days ago`
  return `${Math.floor(days / 30)} months ago`
}

/** The button that opens the form: "Read it", "Read them". */
export function readMetersButtonLabel(count: number): string {
  return count === 1 ? 'Read it' : 'Read them'
}

/** The title and the hint of the form (doc/gui/dashboard.md, "Hour meters"). */
export const READ_METERS_TITLE = 'Read the hour meters'
export const READ_METERS_HINT = 'Leave the number as it is when it has not run since.'

/** A field's label: the equipment and the age of its reading, or that there is none yet. */
export function meterFieldLabel(eq: MeterEquipment, now: Date = new Date()): string {
  return hasNoReading(eq)
    ? `${eq.name ?? ''}, no reading yet`
    : `${eq.name ?? ''}, read ${readingAgeText(eq, now)}`
}

/** The values of the Read the hour meters form, each field as typed, by equipment id. */
export interface ReadMetersValues {
  readings: Record<number, string>
}

/**
 * The form opens prefilled with each current reading — never the total
 * hours — and empty where there is none yet: the app never invents one.
 */
export function newReadMetersForm(list: readonly MeterEquipment[]): ReadMetersValues {
  const readings: Record<number, string> = {}
  for (const eq of list) {
    if (eq.id != null) readings[eq.id] = eq.hours == null ? '' : String(eq.hours)
  }
  return { readings }
}

/** The lowest reading a field accepts: the current one, which it cannot go below; 0 where there is none yet. */
export function meterMin(eq: Pick<EquipmentRow, 'hours'>): number {
  return eq.hours ?? 0
}

/**
 * Whether the form can be saved: at least one field holds a number, and none
 * holds one below its current reading (doc/gui/dashboard.md, "Hour meters").
 * An emptied field is not saved and blocks nothing.
 */
export function canSaveReadMeters(form: ReadMetersValues, list: readonly MeterEquipment[]): boolean {
  let given = false
  for (const eq of list) {
    if (eq.id == null) continue
    const value = readingFromInput(form.readings[eq.id] ?? '')
    if (value == null) continue
    if (!Number.isFinite(value) || value < meterMin(eq)) return false
    given = true
  }
  return given
}

/**
 * The form's fields to read again just before the save (lib/readingChanged.ts):
 * those the user typed in, and those left as prefilled that hold a number. An
 * empty one left alone sends nothing.
 */
export function readMetersFieldsOf(
  form: ReadMetersValues,
  list: readonly MeterEquipment[],
  typed: Readonly<Record<number, boolean>>,
): ReadingField[] {
  return list.flatMap(eq => {
    if (eq.id == null || (!typed[eq.id] && readingFromInput(form.readings[eq.id] ?? '') == null)) return []
    return [{ equipmentId: eq.id, shown: eq.hours ?? null, typed: typed[eq.id] === true }]
  })
}

/** The form with the readings read again in the fields of `changed`. */
export function withMeterReadings(
  form: ReadMetersValues,
  changed: readonly number[],
  readings: Record<number, ReadingNow>,
): ReadMetersValues {
  const next = { ...form.readings }
  for (const id of changed) next[id] = String(readings[id].hours ?? '')
  return { readings: next }
}

/** A save refused, with the reason to show beside its field. */
export interface ReadMetersFailure {
  equipmentId: number
  reason: string
}

/** What a save of the form resolves to. */
export interface ReadMetersResult {
  /** How many readings were saved. */
  saved: number
  failures: ReadMetersFailure[]
}

/** The part of the generated EquipmentApi the form saves through. */
export interface ReadMetersApi {
  updateEquipmentHours(req: { id: number; equipmentHoursInput: EquipmentHoursInput }): Promise<unknown>
}

/**
 * Saves what the form gives (doc/gui/dashboard.md, "Hour meters"): every
 * field that holds a number, changed or not — the reminder goes away for a
 * week — and never an emptied one. Each reading is saved on its own: a
 * refused one keeps the form open with the server's reason beside it, and
 * the others are saved.
 */
export async function saveReadMeters(
  form: ReadMetersValues,
  list: readonly MeterEquipment[],
  api: ReadMetersApi,
): Promise<ReadMetersResult> {
  const failures: ReadMetersFailure[] = []
  let saved = 0
  for (const eq of list) {
    if (eq.id == null) continue
    const value = readingFromInput(form.readings[eq.id] ?? '')
    if (value == null) continue
    try {
      await api.updateEquipmentHours({ id: eq.id, equipmentHoursInput: { hours: value } })
      saved += 1
    } catch (err: unknown) {
      failures.push({ equipmentId: eq.id, reason: await extractErrorMessage(err, 'Failed to update the reading') })
    }
  }
  return { saved, failures }
}

/**
 * How many tasks the new readings made overdue (doc/gui/dashboard.md, "Hour
 * meters"): the tasks in Do next after the save that were not in it when the
 * form opened, compared by task id, and driven by their hours (`due_trigger`)
 * — a reading moves the hours, not a date. A task that left Do next in
 * between does not cancel one that entered it.
 */
export function newlyOverdueByHoursCount(before: readonly TaskRow[], after: readonly TaskRow[]): number {
  const beforeIds = new Set(doNextTasks([...before]).map(t => t.id))
  return doNextTasks([...after]).filter(t => t.dueTrigger === 'hours' && !beforeIds.has(t.id)).length
}

/**
 * What a save shows once the form closes (doc/gui/dashboard.md, "Hour
 * meters"): "Hour meter updated." or "Hour meters updated.", then "2 more
 * overdue." when the new readings made that many tasks overdue — they are
 * now in Do next, higher on the page.
 */
export function readMetersMessage(saved: number, moreOverdue: number): string {
  const base = saved === 1 ? 'Hour meter updated.' : 'Hour meters updated.'
  return moreOverdue > 0 ? `${base} ${moreOverdue} more overdue.` : base
}

function updatedTime(eq: MeterEquipment): number {
  return eq.hoursUpdatedAt ? new Date(eq.hoursUpdatedAt).getTime() : 0
}
