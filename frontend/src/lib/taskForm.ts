import { TaskInput } from '@generated/api/models/TaskInput'
import { CalendarDate, optionalApiDate } from '@/lib/calendar-date'
import { TaskRow } from '@/lib/rows'

// The task form on Equipment detail (Add task and Edit task): its values, how
// it is prefilled, when it can be saved and the request it becomes
// (doc/gui/tasks.md, doc/data-model.md "Task kinds").

export type TaskKind = 'interval' | 'expiry'

export interface TaskFormValues {
  name: string
  description: string
  kind: TaskKind
  /** The number typed, null when none is entered; intervalError says whether it is one. */
  hoursInterval: number | null
  /** The number typed, null when none is entered; intervalError says whether it is one. */
  monthsInterval: number | null
  /** The expiry date of the part fitted now, for an expiry task; '' when none is entered. */
  currentExpiryDate: CalendarDate | ''
}

/** Add task opens empty, as an interval task. */
export function newTaskForm(): TaskFormValues {
  return { name: '', description: '', kind: 'interval', hoursInterval: null, monthsInterval: null, currentExpiryDate: '' }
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
    hoursInterval: task.hoursInterval || null,
    monthsInterval: task.monthsInterval || null,
    currentExpiryDate: task.currentExpiryDate ?? '',
  }
}

/**
 * An interval field as typed: the number, never rounded, or null (none) when
 * the field is empty. A number field reads as empty while it holds no number
 * yet, such as "1." or "-" mid-typing. intervalError refuses what is not an
 * interval: the form never saves a value other than the one typed (#195).
 */
export function intervalFromInput(raw: string): number | null {
  return raw === '' ? null : Number(raw)
}

/** What an interval field shows: the number as typed, so a refused one stays in view; empty for none. */
export function intervalValue(interval: number | null): string {
  return interval == null ? '' : String(interval)
}

/**
 * The message under an interval field that holds no interval: an interval is a
 * whole number, 1 or more (doc/gui/tasks.md, "Task form"). Null for none or a
 * valid one.
 */
export function intervalError(interval: number | null): string | null {
  return interval == null || (Number.isInteger(interval) && interval >= 1) ? null : 'A whole number, 1 or more.'
}

/**
 * A name always; for an interval task, at least one interval and no field
 * intervalError refuses. An expiry task's current expiry date is optional.
 *
 * The hours interval counts even while the form hides it, on an equipment that
 * does not track hours: #181.
 */
export function canSaveTask(form: TaskFormValues): boolean {
  if (!form.name.trim()) return false
  if (form.kind === 'expiry') return true
  if (intervalError(form.hoursInterval) || intervalError(form.monthsInterval)) return false
  return form.hoursInterval != null || form.monthsInterval != null
}

/**
 * The kind-specific fields of a task request: the intervals entered, or the
 * current expiry date.
 *
 * The hours interval is sent even while the form hides it, on an equipment
 * that does not track hours, and the backend then rejects the save: #181.
 */
export function kindFields(form: TaskFormValues): Pick<TaskInput, 'hoursInterval' | 'monthsInterval' | 'currentExpiryDate'> {
  if (form.kind === 'expiry') {
    return { hoursInterval: undefined, monthsInterval: undefined, currentExpiryDate: optionalApiDate(form.currentExpiryDate) }
  }
  return {
    hoursInterval: form.hoursInterval ?? undefined,
    monthsInterval: form.monthsInterval ?? undefined,
  }
}

/** The request Add task and Edit task save, for a task of this equipment. Call only when canSaveTask. */
export function toTaskInput(form: TaskFormValues, equipmentId: number): TaskInput {
  return {
    equipmentId,
    name: form.name.trim(),
    description: form.description.trim() || undefined,
    kind: form.kind,
    ...kindFields(form),
  }
}

/** Which task a save is for: a task of this equipment, or a new one when taskId is null. */
export interface TaskFormContext {
  equipmentId: number
  taskId: number | null
}

/** The part of the generated TaskApi that the task form saves through. */
export interface TaskSaver {
  createTask(req: { taskInput: TaskInput }): Promise<unknown>
  updateTask(req: { id: number, taskInput: TaskInput }): Promise<unknown>
}

/**
 * Saves Add task (no taskId) or Edit task. Resolves to null on success, or to
 * a fixed message on failure: the backend's reason is not shown. Call only
 * when canSaveTask.
 */
export async function saveTask(form: TaskFormValues, ctx: TaskFormContext, api: TaskSaver): Promise<string | null> {
  const { equipmentId, taskId } = ctx
  try {
    if (taskId == null) await api.createTask({ taskInput: toTaskInput(form, equipmentId) })
    else await api.updateTask({ id: taskId, taskInput: toTaskInput(form, equipmentId) })
    return null
  } catch {
    return taskId == null ? 'Failed to add task' : 'Failed to update task'
  }
}

/**
 * What the edit form shows in place of the kind choice, which only Add task
 * offers: the kind cannot change once the task exists.
 */
export function taskKindText(kind: TaskKind): string {
  return kind === 'expiry' ? 'Expiry task' : 'Interval task'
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
 * to null on success, or to the message to show: always "Failed to delete
 * task", whatever the backend says.
 */
export async function deleteTask(taskId: number, api: TaskDeleter): Promise<string | null> {
  try {
    await api.deleteTask({ id: taskId })
    return null
  } catch {
    return 'Failed to delete task'
  }
}
