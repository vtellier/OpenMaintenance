import { i18n } from '@lingui/core'
import { TaskInput } from '@generated/api/models/TaskInput'
import { apiToday, CalendarDate, optionalApiDate } from '@/lib/calendar-date'
import { TaskRow } from '@/lib/rows'
import { codedRefusal } from '@/lib/format'
import { signedOutOr, writeFailureOf } from '@/lib/writeFailure'

// The task form on Equipment detail (Add task and Edit task): its values, how
// it is prefilled, when it can be saved and the request it becomes
// (doc/gui/tasks.md, doc/data-model.md "Task kinds").

export type TaskKind = 'interval' | 'expiry'

export interface TaskFormValues {
  name: string
  description: string
  kind: TaskKind
  /** The text typed in the field, '' for none; intervalError says whether it is an interval. */
  hoursInterval: string
  /** The text typed in the field, '' for none; intervalError says whether it is an interval. */
  monthsInterval: string
  /** The expiry date of the part fitted now, for an expiry task; '' when none is entered. */
  currentExpiryDate: CalendarDate | ''
}

/** Add task opens empty, as an interval task. */
export function newTaskForm(): TaskFormValues {
  return { name: '', description: '', kind: 'interval', hoursInterval: '', monthsInterval: '', currentExpiryDate: '' }
}

/**
 * Edit task opens with the task's values. A task of no known kind is an
 * interval task; a stored interval of 0 is none.
 */
export function taskFormOf(task: TaskRow): TaskFormValues {
  return {
    name: task.name ?? '',
    description: task.description ?? '',
    kind: task.kind === 'expiry' ? 'expiry' : 'interval',
    hoursInterval: storedInterval(task.hoursInterval),
    monthsInterval: storedInterval(task.monthsInterval),
    currentExpiryDate: task.currentExpiryDate ?? '',
  }
}

/** What an interval field opens with on Edit task: the stored interval, or '' for none (missing or 0). */
function storedInterval(interval: number | undefined): string {
  return interval ? String(interval) : ''
}

/**
 * The message under an interval field whose text is not an interval: an
 * interval is a whole number, 1 or more (doc/gui/tasks.md, "Task form"),
 * written in digits only and small enough to be saved as typed. Null for none
 * ('') or a valid one.
 *
 * The field keeps the text typed, never a number parsed from it: a number
 * input handed back "1" while it holds "1.0" shows "1", and the next key then
 * makes "15" (#195). A number field reads as empty while it holds no number
 * yet, such as "1." or "-" mid-typing, so no message shows then.
 */
export function intervalError(text: string): string | null {
  if (text === '') return null
  return /^[0-9]+$/.test(text) && Number(text) >= 1 && Number.isSafeInteger(Number(text)) ? null : i18n._('A whole number, 1 or more.')
}

/** The interval an interval field's text saves: none for ''. Call only when intervalError is null. */
export function intervalOf(text: string): number | undefined {
  return text === '' ? undefined : Number(text)
}

/**
 * The interval fields the form shows: the hours interval only on an equipment
 * that tracks hours. A task keeps the hours interval it had when the
 * hour-meter was turned off, hidden (doc/gui/tasks.md, "Task form"; #181).
 */
function shownIntervals(form: TaskFormValues, tracksHours: boolean): string[] {
  return tracksHours ? [form.hoursInterval, form.monthsInterval] : [form.monthsInterval]
}

/**
 * A name always; for an interval task, at least one interval among the fields
 * shown and none that intervalError refuses. A hidden hours interval neither
 * counts nor blocks. An expiry task's current expiry date is optional.
 */
export function canSaveTask(form: TaskFormValues, tracksHours: boolean): boolean {
  if (!form.name.trim()) return false
  if (form.kind === 'expiry') return true
  const shown = shownIntervals(form, tracksHours)
  if (shown.some(text => intervalError(text))) return false
  return shown.some(text => text !== '')
}

/**
 * The kind-specific fields of a task request: the intervals entered, or the
 * current expiry date. A hidden hours interval is never sent: the backend
 * keeps the stored one.
 */
export function kindFields(form: TaskFormValues, tracksHours: boolean): Pick<TaskInput, 'hoursInterval' | 'monthsInterval' | 'currentExpiryDate'> {
  if (form.kind === 'expiry') {
    return { hoursInterval: undefined, monthsInterval: undefined, currentExpiryDate: optionalApiDate(form.currentExpiryDate) }
  }
  return {
    hoursInterval: tracksHours ? intervalOf(form.hoursInterval) : undefined,
    monthsInterval: intervalOf(form.monthsInterval),
  }
}

/** The request Add task and Edit task save, for a task of this equipment. Call only when canSaveTask. */
export function toTaskInput(form: TaskFormValues, equipmentId: number, tracksHours: boolean): TaskInput {
  return {
    equipmentId,
    name: form.name.trim(),
    description: form.description.trim() || undefined,
    kind: form.kind,
    ...kindFields(form, tracksHours),
  }
}

/**
 * Which task a save is for: a task of this equipment, or a new one when taskId
 * is null; and whether the equipment tracks hours, so the form shows the hours
 * interval.
 */
export interface TaskFormContext {
  equipmentId: number
  taskId: number | null
  tracksHours: boolean
}

/** The part of the generated TaskApi that the task form saves through. */
export interface TaskSaver {
  createTask(req: { slug: string, today: Date, taskInput: TaskInput }): Promise<{ id?: number }>
  updateTask(req: { id: number, today: Date, taskInput: TaskInput }): Promise<unknown>
}

/** What a save of the task form resolves to. */
export interface TaskSaveResult {
  /**
   * Why the save failed, in the app's words for a refusal it knows and never
   * the backend's sentence, or that it is not known whether it saved; null
   * when it saved.
   */
  failure: string | null
  /** The id of the task a new task created, whose page opens; null for an edit. */
  newTaskId: number | null
}

/**
 * Saves Add task (no taskId) or Edit task. Resolves to what the form shows
 * next: the reason it failed, or the id of the task created, whose page
 * opens (doc/gui/tasks.md, "Task form"). Call only when canSaveTask.
 */
export async function saveTask(form: TaskFormValues, ctx: TaskFormContext, slug: string, api: TaskSaver): Promise<TaskSaveResult> {
  const { equipmentId, taskId, tracksHours } = ctx
  try {
    if (taskId == null) {
      const created = await api.createTask({ slug, today: apiToday(), taskInput: toTaskInput(form, equipmentId, tracksHours) })
      return { failure: null, newTaskId: created.id ?? null }
    }
    await api.updateTask({ id: taskId, today: apiToday(), taskInput: toTaskInput(form, equipmentId, tracksHours) })
    return { failure: null, newTaskId: null }
  } catch (err: unknown) {
    const isNew = taskId == null
    const coded = await codedRefusal(err)
    if ((await writeFailureOf(err)).kind === 'unknown') {
      return {
        failure: isNew
          ? i18n._('No answer from the server. Check the maintenance program before saving again.')
          : i18n._('No answer from the server. Check the task before saving again.'),
        newTaskId: null,
      }
    }
    return { failure: signedOutOr(err, coded ?? (isNew ? i18n._('Failed to add task') : i18n._('Failed to update task'))), newTaskId: null }
  }
}

/** The title of the task form: a new task's is "New task in the program" (doc/gui/tasks.md, "Task form"). */
export function taskFormTitle(isNew: boolean): string {
  return isNew ? i18n._('New task in the program') : i18n._('Edit task')
}

/**
 * The line under which an interval task's intervals are asked. The second
 * sentence shows only when both fields show, on an equipment that tracks
 * hours (doc/gui/tasks.md, "Task form").
 */
export function howOftenText(tracksHours: boolean): string {
  return tracksHours
    ? i18n._('How often the manufacturer asks for it. If you give both, the first one reached counts.')
    : i18n._('How often the manufacturer asks for it.')
}

/**
 * What the edit form shows in place of the kind choice, which only Add task
 * offers: the kind cannot change once the task exists.
 */
export function taskKindText(kind: TaskKind): string {
  return kind === 'expiry' ? i18n._('Expiry task') : i18n._('Interval task')
}

/**
 * Whether the form asks for the current expiry date: for an expiry task, and
 * only while it has no intervention, so always on Add task. Logging a
 * replacement sets the date from then on (doc/gui/tasks.md, "Task form").
 */
export function asksCurrentExpiryDate(form: Pick<TaskFormValues, 'kind'>, hasIntervention: boolean): boolean {
  return form.kind === 'expiry' && !hasIntervention
}

// ── Delete task ──

/** The part of the generated TaskApi that Delete task goes through. */
export interface TaskDeleter {
  deleteTask(req: { id: number }): Promise<unknown>
}

/**
 * Deletes the task, with its interventions (the backend cascades). Resolves
 * to null on success, or to the message to show: the refusal when it
 * carries a code, "Failed to delete task" otherwise, or that the browser is
 * signed out.
 */
export async function deleteTask(taskId: number, api: TaskDeleter): Promise<string | null> {
  try {
    await api.deleteTask({ id: taskId })
    return null
  } catch (err: unknown) {
    return signedOutOr(err, await codedRefusal(err) ?? i18n._('Failed to delete task'))
  }
}
