import { Equipment } from '@generated/api/models/Equipment'
import { InterventionInput } from '@generated/api/models/InterventionInput'
import { Task } from '@generated/api/models/Task'
import { extractErrorMessage, formatHours } from '@/lib/format'
import { CalendarDate, today, toApiDate, toApiDateTime } from '@/lib/calendar-date'
import { DecommissionableEquipment, equipmentLabel, isDecommissioned } from '@/lib/decommissioning'
import { InterventionReading, ReadingDoubt, ReadingDoubtContext, readingDoubt } from '@/lib/readingDoubt'
import { InterventionRow } from '@/lib/rows'

// The intervention form (to log, to mark a task done, and to edit): its
// values, how it is prefilled, when it can be saved and the request it
// becomes. Dashboard, Equipment detail and History only say what the form
// opens for (doc/gui/interventions.md).

export interface InterventionFormValues {
  editId: number | null
  equipmentId: number | null
  taskId: number | null
  isExceptional: boolean
  exceptionalLabel: string
  date: CalendarDate | ''
  /** The hour-meter reading; null when none is entered. */
  hours: number | null
  /** The expiry date of the part fitted, for an expiry task; '' when none is entered. */
  expiryDate: CalendarDate | ''
  location: string
  performedBy: string
  comments: string
}

export interface InterventionFormContext {
  equipments: Pick<Equipment, 'id' | 'tracksHours' | 'hours'>[]
  tasks: Pick<Task, 'id' | 'equipmentId' | 'kind'>[]
}

/**
 * What the form opens for: a new log on an equipment, Done on a task row
 * (its equipment and task selected), or an existing intervention to edit.
 */
export type InterventionFormSource =
  | { new: { equipmentId: number | null } }
  | { done: { taskId: number } }
  | { edit: InterventionRow }

/**
 * The reading a new log starts at: the equipment's current one, or none when it
 * does not track hours or has no reading yet. Never invent one.
 */
function startingReading(equipmentId: number | null, ctx: InterventionFormContext): number | null {
  const eq = ctx.equipments.find(e => e.id === equipmentId)
  return eq?.tracksHours ? (eq.hours ?? null) : null
}

function equipmentOfTask(taskId: number | null | undefined, ctx: InterventionFormContext): number | null {
  if (taskId == null) return null
  return ctx.tasks.find(t => t.id === taskId)?.equipmentId ?? null
}

function newLog(equipmentId: number | null, taskId: number | null, ctx: InterventionFormContext): InterventionFormValues {
  return {
    editId: null,
    equipmentId,
    taskId,
    isExceptional: false,
    exceptionalLabel: '',
    date: today(),
    hours: startingReading(equipmentId, ctx),
    expiryDate: '',
    location: '',
    performedBy: '',
    comments: '',
  }
}

export function prefill(source: InterventionFormSource, ctx: InterventionFormContext): InterventionFormValues {
  if ('new' in source) return newLog(source.new.equipmentId, null, ctx)
  if ('done' in source) {
    const { taskId } = source.done
    return newLog(equipmentOfTask(taskId, ctx), taskId, ctx)
  }
  const inv = source.edit
  return {
    editId: inv.id ?? null,
    equipmentId: inv.equipmentId ?? equipmentOfTask(inv.taskId, ctx),
    taskId: inv.taskId ?? null,
    isExceptional: inv.taskId == null,
    exceptionalLabel: inv.exceptionalLabel ?? '',
    date: inv.date ?? '',
    hours: inv.hoursAt ?? null,
    expiryDate: inv.expiryDate ?? '',
    location: inv.location ?? '',
    performedBy: inv.performedBy ?? '',
    comments: inv.comments ?? '',
  }
}

/**
 * The equipment picker's options: the equipments in service first, then the
 * decommissioned ones, marked, each part in the order given. Past work on a
 * decommissioned equipment can still be logged.
 */
export function equipmentChoices(equipments: (Pick<Equipment, 'id' | 'name'> & DecommissionableEquipment)[]): { id: number | undefined, label: string }[] {
  const inService = equipments.filter(eq => !isDecommissioned(eq))
  const decommissioned = equipments.filter(eq => isDecommissioned(eq))
  return [...inService, ...decommissioned].map(eq => ({ id: eq.id, label: equipmentLabel(eq) }))
}

/** The form's title: editing an intervention, or logging one. */
export function formTitle(form: Pick<InterventionFormValues, 'editId'>): string {
  return form.editId != null ? 'Edit intervention' : 'Log intervention'
}

/** The Task picker's options: the tasks of the equipment picked, none until one is. */
export function taskChoices<T extends { equipmentId?: number }>(form: Pick<InterventionFormValues, 'equipmentId'>, tasks: T[]): T[] {
  if (form.equipmentId == null) return []
  return tasks.filter(t => t.equipmentId === form.equipmentId)
}

/** Whether the form asks for a reading: the equipment picked tracks hours. */
export function showsHours(form: Pick<InterventionFormValues, 'equipmentId'>, ctx: InterventionFormContext): boolean {
  if (form.equipmentId == null) return false
  return ctx.equipments.find(e => e.id === form.equipmentId)?.tracksHours ?? false
}

/**
 * The warning under Hours when the reading entered is lower than the
 * equipment's current one: the save stays allowed, and the equipment's hours
 * are not lowered (doc/gui/interventions.md, "Validation rules"). Null when
 * there is nothing to warn about: no reading entered, or no current one to
 * compare with.
 */
export function hoursWarning(form: Pick<InterventionFormValues, 'equipmentId' | 'hours'>, ctx: InterventionFormContext): string | null {
  const current = startingReading(form.equipmentId, ctx)
  if (form.hours == null || current == null || form.hours >= current) return null
  return `Lower than the equipment's current reading of ${formatHours(current)}. The equipment's hours will not be lowered.`
}

/**
 * The form once the exceptional switch is set: checking it clears the task,
 * unchecking it clears the exceptional label. A new object: the form given is
 * unchanged.
 */
export function withExceptional(form: InterventionFormValues, isExceptional: boolean): InterventionFormValues {
  return isExceptional
    ? { ...form, isExceptional, taskId: null }
    : { ...form, isExceptional, exceptionalLabel: '' }
}

/** Picks the equipment: its tasks replace the previous one's, and the reading starts at its current one. */
export function selectEquipment(form: InterventionFormValues, equipmentId: number | null, ctx: InterventionFormContext): void {
  form.equipmentId = equipmentId
  form.taskId = null
  form.hours = startingReading(equipmentId, ctx)
}

/**
 * Whether the form logs the part fitted on an expiry task: a standard
 * intervention whose task is one. The form then asks for its expiry date.
 */
export function isExpiryTask(form: InterventionFormValues, ctx: InterventionFormContext): boolean {
  if (form.isExceptional || form.taskId == null) return false
  return ctx.tasks.find(t => t.id === form.taskId)?.kind === 'expiry'
}

/**
 * Date always; a task for a standard intervention, and the part's expiry date
 * when it is an expiry task (any date, past included); an equipment and a
 * label for an exceptional one.
 */
export function canSave(form: InterventionFormValues, ctx: InterventionFormContext): boolean {
  if (!form.date) return false
  if (form.isExceptional) return form.equipmentId != null && form.exceptionalLabel.trim() !== ''
  if (form.taskId == null) return false
  return !isExpiryTask(form, ctx) || form.expiryDate !== ''
}

export interface InterventionRequest {
  /** The intervention being edited; absent when logging a new one. */
  id: number | undefined
  interventionInput: InterventionInput
}

/**
 * The request the form saves. The reading is sent whenever the equipment
 * tracks hours and one is entered, 0 included. The expiry date is sent only
 * for an expiry task. Call only when canSave.
 */
export function toRequest(form: InterventionFormValues, ctx: InterventionFormContext): InterventionRequest {
  const tracksHours = ctx.equipments.find(e => e.id === form.equipmentId)?.tracksHours ?? false
  const common = {
    date: toApiDateTime(form.date as CalendarDate),
    hoursAt: tracksHours && form.hours != null ? form.hours : undefined,
    location: form.location.trim() || undefined,
    performedBy: form.performedBy.trim() || undefined,
    comments: form.comments.trim() || undefined,
  }
  const interventionInput: InterventionInput = form.isExceptional
    ? { equipmentId: form.equipmentId ?? undefined, exceptionalLabel: form.exceptionalLabel.trim(), ...common }
    : isExpiryTask(form, ctx)
      ? { taskId: form.taskId ?? undefined, ...common, expiryDate: toApiDate(form.expiryDate as CalendarDate) }
      : { taskId: form.taskId ?? undefined, ...common }
  return { id: form.editId ?? undefined, interventionInput }
}

/** The part of the generated InterventionApi the form saves through. */
export interface InterventionSaver {
  createIntervention(req: { slug: string, interventionInput: InterventionInput }): Promise<unknown>
  updateIntervention(req: { id: number, interventionInput: InterventionInput }): Promise<unknown>
}

/** Saves the form. Resolves to null on success, or to the reason it failed, as the backend gives it. */
export async function save(form: InterventionFormValues, ctx: InterventionFormContext, slug: string, api: InterventionSaver): Promise<string | null> {
  const { id, interventionInput } = toRequest(form, ctx)
  try {
    if (id != null) await api.updateIntervention({ id, interventionInput })
    else await api.createIntervention({ slug, interventionInput })
    return null
  } catch (err: unknown) {
    return extractErrorMessage(err, 'Failed to save intervention')
  }
}

/**
 * The doubt the save of an edit leaves on the equipment's reading
 * (readingDoubt), or null; always null for a new log. Computed before saving,
 * from the reading and the interventions as they were: the edit never lowers
 * the reading, the user decides once it is saved.
 */
export function doubtLeftByEdit(
  source: InterventionFormSource,
  form: InterventionFormValues,
  ctx: InterventionFormContext & ReadingDoubtContext,
): ReadingDoubt | null {
  if (!('edit' in source)) return null
  const after = toRequest(form, ctx).interventionInput
  return readingDoubt({ edited: source.edit, to: { equipmentId: form.equipmentId, hoursAt: after.hoursAt } }, ctx)
}

// ── Delete an intervention ──

/** The part of the generated InterventionApi that deleting an intervention goes through. */
export interface InterventionDeleter {
  deleteIntervention(req: { id: number }): Promise<unknown>
}

/**
 * Deletes the intervention. Resolves to the doubt the delete leaves on its
 * equipment's reading (readingDoubt, computed from the data as it was before
 * the delete), or to the message to show: always "Failed to delete
 * intervention", whatever the backend says. Call only for a saved
 * intervention (one with an id).
 */
export async function deleteIntervention(
  intervention: InterventionReading,
  ctx: ReadingDoubtContext,
  api: InterventionDeleter,
): Promise<{ doubt: ReadingDoubt | null } | { error: string }> {
  const doubt = readingDoubt({ deleted: intervention }, ctx)
  try {
    await api.deleteIntervention({ id: intervention.id! })
    return { doubt }
  } catch {
    return { error: 'Failed to delete intervention' }
  }
}
