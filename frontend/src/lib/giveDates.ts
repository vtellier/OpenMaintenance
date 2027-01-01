import { i18n } from '@lingui/core'
import type { EquipmentHoursInput } from '@generated/api/models/EquipmentHoursInput'
import type { InterventionInput } from '@generated/api/models/InterventionInput'
import type { TaskInput } from '@generated/api/models/TaskInput'
import type { TaskMissingEnum } from '@generated/api/models/Task'
import { apiToday, toApiDate } from '@/lib/calendar-date'
import type { CalendarDate } from '@/lib/calendar-date'
import { counted } from '@/lib/durationText'
import { readingFromInput } from '@/lib/hoursForm'
import { COMMISSIONED_AT_HASH } from '@/lib/incomplete'
import type { EquipmentRow, TaskRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'
import { writeFailureMessage } from '@/lib/writeFailure'

// The rules of the Give the missing dates form (doc/gui/tasks.md, "Give the
// missing dates"; doc/data-model.md, "Incomplete"): one form for every
// incomplete task it is opened with, all of the space's from Home or the one
// of a task page. Each value it gives is saved on its own. Pages only render.

/** The hint under the form's title (doc/gui/tasks.md, "Give the missing dates"). */
export function giveDatesHint(): string {
  return i18n._("A rough date is enough. Leave empty the ones you don't know, they stay on the list.")
}

/** The label and the link under the Last done fields (doc/gui/tasks.md, "Give the missing dates"). */
export function neverDoneLabel(): string {
  return i18n._('Never done?')
}

export function neverDoneLinkText(): string {
  return i18n._('Give the date the equipment entered service instead')
}

/** The comment of the intervention a Last done saves (doc/gui/tasks.md, "Give the missing dates"). */
export function startingPointComment(): string {
  return i18n._('Starting point.')
}

/** Said under At how many hours while it is filled and its Last done is not (doc/gui/tasks.md, "Give the missing dates"). */
export function atHoursNeedsDate(): string {
  return i18n._('Give the Last done date too, or leave this empty.')
}

// ── The button that opens the form, and its title ──

/**
 * The label of the button that opens the form: Give the reading when only
 * readings are missing, Give a date for one task, Give dates for several
 * (doc/gui/dashboard.md, "Tasks that may be overdue"; doc/gui/tasks.md,
 * "Task page").
 */
export function giveDatesButtonLabel(tasks: readonly TaskRow[]): string {
  const onlyReadings = tasks.length > 0 && tasks.every(t => (t.missing ?? []).every(code => code === 'hours_reading'))
  if (onlyReadings) return i18n._('Give the reading')
  return tasks.length === 1 ? i18n._('Give a date') : i18n._('Give dates')
}

/** The form's title: the task's name for a single one, When were they last done? for several. */
export function giveDatesTitle(tasks: readonly TaskRow[]): string {
  return tasks.length === 1 ? tasks[0].name ?? '' : i18n._('When were they last done?')
}

// ── The fields ──

/** The date fields a task shows, from what it lacks (doc/gui/tasks.md, "Give the missing dates"). */
export interface TaskDateFields {
  /** Last done, for a missing date baseline. */
  lastDone: boolean
  /** At how many hours, optional, for a task that also has an hours interval on an equipment that tracks hours. */
  atHours: boolean
  /** Expiry date printed on it, for a missing expiry date. */
  expiryDate: boolean
}

/**
 * The fields a task shows. At how many hours rides along with Last done: an
 * intervention needs its date. It shows only while the equipment tracks
 * hours, like the hours interval of the task form, which a meter turned off
 * hides (doc/gui/tasks.md, "Task form").
 */
export function taskDateFields(
  task: Pick<TaskRow, 'missing' | 'hoursInterval'>,
  eq: Pick<EquipmentRow, 'tracksHours'> | undefined,
): TaskDateFields {
  const missing = task.missing ?? []
  const lastDone = missing.includes('date_baseline')
  return {
    lastDone,
    atHours: lastDone && task.hoursInterval != null && eq?.tracksHours === true,
    expiryDate: missing.includes('expiry_date'),
  }
}

/** Whether the form asks the equipment's reading: one of its tasks lacks it. Once per equipment. */
export function asksMeterNow(tasks: readonly TaskRow[], equipmentId: number): boolean {
  return tasks.some(t => t.equipmentId === equipmentId && (t.missing ?? []).includes('hours_reading'))
}

/** The address the Never done? link opens: the equipment's edit form at In service since. */
export function neverDoneHref(slug: string, equipmentId: number): string {
  return spacePath(slug, '/equipments/' + equipmentId + '/edit') + COMMISSIONED_AT_HASH
}

// ── The form's values ──

/** The values of the Give the missing dates form, each field by the id of what it belongs to. */
export interface GiveDatesValues {
  /** The Last done date of a task, by task id; '' while empty. */
  lastDone: Record<number, CalendarDate | ''>
  /** At how many hours, as typed, by task id; '' while empty. */
  atHours: Record<number, string>
  /** The expiry date printed on it, by task id; '' while empty. */
  expiryDate: Record<number, CalendarDate | ''>
  /** Hour meter now, as typed, by equipment id; '' while empty. */
  meterNow: Record<number, string>
}

/** The form opens empty: the app never invents a value (doc/data-model.md, "Incomplete"). */
export function newGiveDatesForm(): GiveDatesValues {
  return { lastDone: {}, atHours: {}, expiryDate: {}, meterNow: {} }
}

/**
 * Whether a task has At how many hours filled and no Last done: an
 * intervention needs its date, so a save would drop the hours.
 */
export function atHoursLacksDate(form: GiveDatesValues, taskId: number): boolean {
  return !form.lastDone[taskId] && readingFromInput(form.atHours[taskId] ?? '') != null
}

/**
 * Whether the form can be saved: at least one value given — a Last done, an
 * expiry date, or a reading — no Last done after today, and no task with
 * hours but no date, which the save would drop (doc/gui/tasks.md, "Give the
 * missing dates").
 */
export function canSaveGiveDates(
  form: GiveDatesValues,
  tasks: readonly TaskRow[],
  equipments: readonly EquipmentRow[],
  today: CalendarDate,
): boolean {
  let given = false
  for (const task of tasks) {
    if (task.id == null) continue
    const eq = equipments.find(e => e.id === task.equipmentId)
    const fields = taskDateFields(task, eq)
    const lastDone = form.lastDone[task.id]
    if (fields.atHours && atHoursLacksDate(form, task.id)) return false
    if (fields.lastDone && lastDone) {
      if (lastDone > today) return false
      given = true
    }
    if (fields.expiryDate && form.expiryDate[task.id]) given = true
  }
  for (const eq of equipments) {
    if (eq.id == null || !asksMeterNow(tasks, eq.id)) continue
    if (readingFromInput(form.meterNow[eq.id] ?? '') != null) given = true
  }
  return given
}

// ── The save ──

/** A save refused, with the reason to show beside what it was for. */
export type GiveDatesFailure =
  | { kind: 'task'; taskId: number; reason: string }
  | { kind: 'equipment'; equipmentId: number; reason: string }

/** A missing value a save stored: the task it belongs to, and the code it fills. */
export interface FilledValue {
  taskId: number
  code: TaskMissingEnum
}

/** What a save of the form resolves to. */
export interface GiveDatesResult {
  /** The values the save stored, each as the task and the missing code it fills. */
  filled: FilledValue[]
  failures: GiveDatesFailure[]
}

/** The part of the generated clients the form saves through. */
export interface GiveDatesApi {
  createIntervention(req: { slug: string; interventionInput: InterventionInput }): Promise<unknown>
  updateTask(req: { id: number; today: Date; taskInput: TaskInput }): Promise<unknown>
  updateEquipmentHours(req: { id: number; equipmentHoursInput: EquipmentHoursInput }): Promise<unknown>
}

/**
 * The task request an expiry date saves: the task's own values, which
 * UpdateTask rewrites whole (its description included), and the expiry date
 * given as its current one (doc/gui/tasks.md, "Give the missing dates").
 */
function expiryDateTaskInput(task: TaskRow, equipmentId: number, expiryDate: CalendarDate): TaskInput {
  return {
    equipmentId,
    name: task.name ?? '',
    description: task.description,
    kind: task.kind,
    hoursInterval: task.hoursInterval,
    monthsInterval: task.monthsInterval,
    currentExpiryDate: toApiDate(expiryDate),
  }
}

/**
 * Saves what the form gives, each value on its own (doc/gui/tasks.md, "Give
 * the missing dates"): a Last done as an intervention with the Starting
 * point comment, an expiry date as the task's current one, and a reading as
 * the equipment's, once per equipment and before the interventions, so an
 * hours_at cannot raise the reading a reading field has just set below it.
 * A refused one keeps its reason beside it, as does one whose answer is lost,
 * with where to check; the others are saved. Resolves
 * to the values stored — a saved intervention with a reading fills
 * hours_reading too, like any intervention with hours_at (doc/data-model.md,
 * "What changes the reading") — and the refusals.
 */
export async function saveGivenDates(
  form: GiveDatesValues,
  tasks: readonly TaskRow[],
  equipments: readonly EquipmentRow[],
  slug: string,
  api: GiveDatesApi,
): Promise<GiveDatesResult> {
  const failures: GiveDatesFailure[] = []
  const filled: FilledValue[] = []

  // Credits the reading a save raised to every task of the equipment that lacks it.
  const creditReading = (equipmentId: number) => {
    for (const task of tasks) {
      if (task.id != null && task.equipmentId === equipmentId && (task.missing ?? []).includes('hours_reading')) {
        filled.push({ taskId: task.id, code: 'hours_reading' })
      }
    }
  }

  // The readings first, once per equipment.
  for (const eq of equipments) {
    if (eq.id == null || !asksMeterNow(tasks, eq.id)) continue
    const hours = readingFromInput(form.meterNow[eq.id] ?? '')
    if (hours == null) continue
    try {
      await api.updateEquipmentHours({ id: eq.id, equipmentHoursInput: { hours } })
      creditReading(eq.id)
    } catch (err: unknown) {
      failures.push({
        kind: 'equipment',
        equipmentId: eq.id,
        reason: await writeFailureMessage(err, i18n._('Failed to save the reading'), i18n._('the hour meter')),
      })
    }
  }

  // Then each task's own value.
  for (const task of tasks) {
    if (task.id == null || task.equipmentId == null) continue
    const eq = equipments.find(e => e.id === task.equipmentId)
    const fields = taskDateFields(task, eq)
    const lastDone = form.lastDone[task.id]
    const expiryDate = form.expiryDate[task.id]
    if (fields.lastDone && lastDone) {
      const hoursAt = fields.atHours ? readingFromInput(form.atHours[task.id] ?? '') : null
      try {
        await api.createIntervention({
          slug,
          interventionInput: {
            taskId: task.id,
            date: toApiDate(lastDone),
            hoursAt: hoursAt ?? undefined,
            comments: startingPointComment(),
          },
        })
        filled.push({ taskId: task.id, code: 'date_baseline' })
        if (hoursAt != null) creditReading(task.equipmentId)
      } catch (err: unknown) {
        failures.push({
          kind: 'task',
          taskId: task.id,
          reason: await writeFailureMessage(err, i18n._('Failed to save the date'), i18n._('the history')),
        })
      }
    } else if (fields.expiryDate && expiryDate) {
      try {
        await api.updateTask({ id: task.id, today: apiToday(), taskInput: expiryDateTaskInput(task, task.equipmentId, expiryDate) })
        filled.push({ taskId: task.id, code: 'expiry_date' })
      } catch (err: unknown) {
        failures.push({
          kind: 'task',
          taskId: task.id,
          reason: await writeFailureMessage(err, i18n._('Failed to save the expiry date'), i18n._('the task')),
        })
      }
    }
  }

  return { filled, failures }
}

// ── The message ──

/**
 * How many of the form's tasks became complete over its saves: every value
 * each one lacks has been filled (doc/gui/tasks.md, "Give the missing
 * dates"). A task counts once, however many saves filled its values.
 */
export function completedTasks(tasks: readonly TaskRow[], filled: readonly FilledValue[]): number {
  const filledOf = new Map<number, Set<TaskMissingEnum>>()
  for (const value of filled) {
    const codes = filledOf.get(value.taskId) ?? new Set<TaskMissingEnum>()
    codes.add(value.code)
    filledOf.set(value.taskId, codes)
  }
  let count = 0
  for (const task of tasks) {
    if (task.id == null) continue
    const missing = task.missing ?? []
    if (missing.length === 0) continue
    const codes = filledOf.get(task.id)
    if (codes !== undefined && missing.every(code => codes.has(code))) count += 1
  }
  return count
}

/**
 * What a save shows once the form closes: how many tasks became complete, so
 * the app can tell when they are due; "Saved." when what was given left every
 * task incomplete (doc/gui/tasks.md, "Give the missing dates").
 */
export function giveDatesMessage(completed: number): string {
  if (completed === 0) return i18n._('Saved.')
  return i18n._(
    '{count, plural, one {{amount} date saved. The app can now tell when it is due.} other {{amount} dates saved. The app can now tell when they are due.}}',
    counted(completed),
  )
}
