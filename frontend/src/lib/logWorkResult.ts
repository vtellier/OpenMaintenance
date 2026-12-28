import type { Intervention } from '@generated/api/models/Intervention'
import type { InterventionUndo } from '@generated/api/models/InterventionUndo'
import { detectLocale, formatCalendarDate } from '@/lib/locale'
import { formatHours, responseOf, signedOutMessage } from '@/lib/format'
import type { EquipmentRow, TaskRow } from '@/lib/rows'
import { timingText } from '@/lib/timingText'

// The rules of Log work's result and Undo (doc/gui/interventions.md, "The
// result" and "Undo"; doc/data-model.md, "Logging several jobs"): the lines of
// the result dialog — each saved job with its name and equipment, each task
// with its next date or how late it still is, a one-off repair in the history
// — and the undo token sent back as it is, with the words of a refusal. Pages
// only render them.

/** A line of the result dialog: one saved job, and what comes next of it. */
export interface ResultLine {
  /**
   * The line's key: the saved job's id when the answer gave one, else what
   * identifies the job in the answer — its task's id, or the one-off
   * repair's label (resultLineKey). Read only from the saved jobs, which do
   * not change while the dialog is open, so the key is stable across its
   * renders.
   */
  key: string
  /** The task's name, or the one-off repair's label; '' when the task is gone from the list. */
  name: string
  /** The equipment's name; '' when it is gone from the list. */
  equipmentName: string
  /**
   * The right-hand text: the next date ("Next: 24 Apr or 612 h"), how late a
   * task logged with an old date still is ("Still 12 days late"), "In the
   * history" for a one-off repair; null when there is nothing to say.
   */
  text: string | null
}

/**
 * The result dialog's lines, one per saved job in the order saved
 * (doc/gui/interventions.md, "The result"). A task's next date is read from
 * the task rows as they are once the save is reloaded, never recomputed; a
 * one-off repair changes no due date and reads "In the history".
 */
export function resultLines(interventions: Intervention[], tasks: TaskRow[], equipments: EquipmentRow[], now: Date = new Date()): ResultLine[] {
  const taskById = new Map(tasks.map(t => [t.id, t]))
  const equipmentById = new Map(equipments.map(e => [e.id, e]))
  const equipmentNameOf = (id: number | null | undefined) => (id == null ? '' : equipmentById.get(id)?.name ?? '')
  return interventions.map(intervention => {
    const equipmentName = equipmentNameOf(intervention.equipmentId)
    const key = resultLineKey(intervention)
    if (intervention.taskId == null) {
      return { key, name: intervention.exceptionalLabel ?? '', equipmentName, text: 'In the history' }
    }
    const task = taskById.get(intervention.taskId)
    return {
      key,
      name: task?.name ?? '',
      equipmentName,
      text: task == null ? null : nextDateText(task, now),
    }
  })
}

/**
 * The key of a saved job's line: its id when the answer gave one, else what
 * identifies the job in the answer — its task's id, or the one-off repair's
 * label. Unique within a batch, which logs each task once and at most one
 * one-off repair, and stable while the dialog is open: it reads only the
 * saved jobs, never the task rows a reload can change under the dialog.
 */
function resultLineKey(intervention: Intervention): string {
  if (intervention.id != null) return String(intervention.id)
  if (intervention.taskId != null) return `task-${intervention.taskId}`
  return `one-off-${intervention.exceptionalLabel ?? ''}`
}

/**
 * The right-hand text of a saved task (doc/gui/interventions.md, "The
 * result"): its next date, the date and the hours joined with "or" when it
 * has both; how late it still is when the job was logged with an old date and
 * the task is still overdue. When there is no next date to read, the timing
 * text says what stands; a task never due (a decommissioned equipment) gives
 * nothing.
 */
export function nextDateText(task: TaskRow, now: Date = new Date()): string | null {
  const timing = timingText(task, { now })
  if (task.dueStatus === 'overdue') {
    return timing === null ? null : 'Still ' + lowerFirst(timing.short)
  }
  const parts = [formatCalendarDate(task.nextDueDate, now, detectLocale()), formatHours(task.nextDueHours)].filter(part => part !== '')
  if (parts.length > 0) return 'Next: ' + parts.join(' or ')
  return timing?.short ?? null
}

/** The first letter lowered, so a timing text follows "Still ": "Still due today". */
function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1)
}

/** The part of the generated InterventionApi the undo goes through. */
export interface LogWorkUndoApi {
  undoInterventionBatch(req: { slug: string, interventionUndo: InterventionUndo }): Promise<void>
}

/** The words of an undo refused because something changed since (doc/gui/interventions.md, "Undo"). */
export const UNDO_CHANGED_SINCE = 'Something changed since. Delete these jobs from the history instead.'

/**
 * Sends the batch's undo token back as it is (doc/data-model.md, "Logging
 * several jobs"): in one transaction the jobs are deleted with their photos
 * and what they changed is put back. Resolves to null when it is done, or to
 * the words of the refusal: the spec's sentence when something changed since,
 * the server's reason when it gives one, a fallback when nothing answers.
 */
export async function undoBatch(slug: string, undo: InterventionUndo, api: LogWorkUndoApi): Promise<string | null> {
  try {
    await api.undoInterventionBatch({ slug, interventionUndo: undo })
    return null
  } catch (err: unknown) {
    const response = responseOf(err)
    if (response?.status === 409) return UNDO_CHANGED_SINCE
    if (response?.status === 401) return signedOutMessage
    if (response !== null) {
      try {
        const body = await response.json() as { error?: unknown }
        if (typeof body?.error === 'string') return body.error
      } catch { /* no reason given */ }
    }
    return 'Failed to undo the jobs'
  }
}
