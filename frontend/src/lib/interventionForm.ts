import { i18n } from '@lingui/core'
import { Equipment } from '@generated/api/models/Equipment'
import { InterventionInput } from '@generated/api/models/InterventionInput'
import { Task } from '@generated/api/models/Task'
import { codedRefusal, formatHours, signedOutMessage } from '@/lib/format'
import { CalendarDate, today, toApiDate } from '@/lib/calendar-date'
import { DecommissionableEquipment, equipmentLabel, isDecommissioned } from '@/lib/decommissioning'
import { pastReadingHint } from '@/lib/logWorkStep2'
import { isReplacement, replacementAfter } from '@/lib/meterReplacement'
import { InterventionReading, ReadingDoubt, ReadingDoubtContext, readingDoubt, ReadingQuestion } from '@/lib/readingDoubt'
import type { ReadingField } from '@/lib/readingChanged'
import { InterventionRow } from '@/lib/rows'
import { signedOutOr, writeFailureOf } from '@/lib/writeFailure'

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
  /**
   * Set while the reading field holds the equipment's current reading, put
   * there by the form itself (a new log, an equipment picked) and not yet
   * edited: on a date in the past, readingHint asks what the counter showed
   * that day (doc/gui/interventions.md, "Step 2: details", 3). Never set on
   * an edit's stored reading, nor once the user edits the field.
   */
  hoursCurrent?: boolean
  /** The expiry date of the part fitted, for an expiry task; '' when none is entered. */
  expiryDate: CalendarDate | ''
  location: string
  performedBy: string
  comments: string
  /**
   * Set when the form records an hour-meter replacement: `hours` is then the
   * old counter's last reading, and this holds the new one's first, null while
   * empty. An intervention is a replacement for its whole life, so the form
   * never turns it on or off.
   */
  replacement?: { meterStart: number | null }
  /**
   * On an edit, the equipment and reading the job was logged with: picking
   * that equipment again in Change restores its stored reading, which the
   * form opened with (doc/gui/interventions.md, "Edit past work").
   */
  editOrigin?: { equipmentId: number | null, hours: number | null }
}

export interface InterventionFormContext {
  equipments: Pick<Equipment, 'id' | 'name' | 'tracksHours' | 'hours'>[]
  tasks: Pick<Task, 'id' | 'name' | 'equipmentId' | 'kind'>[]
  /** The interventions loaded, for the equipment's hour-meter replacements. */
  interventions?: InterventionReading[]
}

/**
 * What the form opens for: a new log on an equipment, Done on a task row
 * (its equipment and task selected), an hour-meter replacement on an
 * equipment, or an existing intervention to edit.
 */
export type InterventionFormSource =
  | { new: { equipmentId: number | null } }
  | { done: { taskId: number } }
  | { replacement: { equipmentId: number } }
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
  const hours = startingReading(equipmentId, ctx)
  return {
    editId: null,
    equipmentId,
    taskId,
    isExceptional: false,
    exceptionalLabel: '',
    date: today(),
    hours,
    hoursCurrent: hours != null,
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
  if ('replacement' in source) {
    return {
      ...newLog(source.replacement.equipmentId, null, ctx),
      isExceptional: true,
      exceptionalLabel: i18n._('Hour meter replaced'),
      replacement: { meterStart: 0 },
    }
  }
  const inv = source.edit
  const equipmentId = inv.equipmentId ?? equipmentOfTask(inv.taskId, ctx)
  return {
    editId: inv.id ?? null,
    equipmentId,
    taskId: inv.taskId ?? null,
    isExceptional: inv.taskId == null,
    exceptionalLabel: inv.exceptionalLabel ?? '',
    date: inv.date ?? '',
    hours: inv.hoursAt ?? null,
    expiryDate: inv.expiryDate ?? '',
    location: inv.location ?? '',
    performedBy: inv.performedBy ?? '',
    comments: inv.comments ?? '',
    editOrigin: { equipmentId, hours: inv.hoursAt ?? null },
    ...(isReplacement(inv) && { replacement: { meterStart: inv.meterStart ?? null } }),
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

/** The form's title: editing a job or an hour meter replacement, or logging work. */
export function formTitle(form: Pick<InterventionFormValues, 'editId' | 'replacement'>): string {
  if (form.replacement) return form.editId != null ? i18n._('Edit the hour meter replacement') : i18n._('Hour meter replaced')
  return form.editId != null ? i18n._('Edit this job') : i18n._('Log work')
}

/**
 * How the form shows what was done: the pickers of a new log or a task
 * marked done, the text of an edit with Change to pick another task, another
 * equipment or a one-off repair, or the fixed text of an hour-meter
 * replacement, which cannot move (doc/gui/interventions.md, "Edit past work"
 * and "Hour-meter replacement mode").
 */
export function whatWasDoneMode(form: Pick<InterventionFormValues, 'editId' | 'replacement'>): 'pickers' | 'changeable' | 'fixed' {
  if (form.replacement) return 'fixed'
  if (form.editId != null) return 'changeable'
  return 'pickers'
}

/**
 * What was done as text: the equipment and the task, or the equipment and
 * one-off repair on a one-off repair; the equipment alone on a replacement
 * (doc/gui/interventions.md, "Edit past work" and "Hour-meter replacement
 * mode"). What is unknown is left out.
 */
export function whatWasDoneText(
  form: Pick<InterventionFormValues, 'equipmentId' | 'taskId' | 'isExceptional' | 'replacement'>,
  ctx: InterventionFormContext,
): string {
  const equipment = ctx.equipments.find(e => e.id === form.equipmentId)?.name ?? ''
  if (form.replacement) return equipment
  if (form.isExceptional) {
    return equipment === '' ? i18n._('one-off repair') : i18n._('{equipment} · one-off repair', { equipment })
  }
  const what = ctx.tasks.find(t => t.id === form.taskId)?.name ?? ''
  return [equipment, what].filter(part => part !== '').join(' · ')
}

/**
 * The label of the reading field: Hours on a new log, Hour meter on an edit
 * (doc/gui/interventions.md, "Edit past work"), the old counter's last
 * reading on a replacement (doc/gui/interventions.md, "Hour-meter
 * replacement mode").
 */
export function hoursLabel(form: Pick<InterventionFormValues, 'editId' | 'replacement'>): string {
  if (form.replacement) return i18n._("Old counter's last reading")
  if (form.editId != null) return i18n._('Hour meter')
  return i18n._('Hours')
}

export function hoursFieldLabel(form: Pick<InterventionFormValues, 'editId' | 'replacement'>): string {
  if (form.replacement) return i18n._("Old counter's last reading *")
  return hoursLabel(form)
}

/** The Task picker's options: the tasks of the equipment picked, none until one is. */
export function taskChoices<T extends { equipmentId?: number }>(form: Pick<InterventionFormValues, 'equipmentId'>, tasks: T[]): T[] {
  if (form.equipmentId == null) return []
  return tasks.filter(t => t.equipmentId === form.equipmentId)
}

/** Whether the form asks for a reading: the equipment picked tracks hours, or the form records a replacement. */
export function showsHours(form: Pick<InterventionFormValues, 'equipmentId' | 'replacement'>, ctx: InterventionFormContext): boolean {
  if (form.replacement) return true
  if (form.equipmentId == null) return false
  return ctx.equipments.find(e => e.id === form.equipmentId)?.tracksHours ?? false
}

/**
 * The warning under Hours when the reading entered is lower than the
 * equipment's current one: the save stays allowed, and the equipment keeps
 * its reading (doc/gui/interventions.md, "Step 2: details", 3). Null when
 * there is nothing to warn about: no reading entered, or no current one to
 * compare with, or a reading of an hour-meter replaced since.
 */
export function hoursWarning(form: Pick<InterventionFormValues, 'equipmentId' | 'hours' | 'replacement'> & { date?: InterventionFormValues['date'] }, ctx: InterventionFormContext): string | null {
  if (form.replacement || replacementAfter(ctx.interventions ?? [], form.equipmentId, form.date)) return null
  const current = startingReading(form.equipmentId, ctx)
  if (form.hours == null || current == null || form.hours >= current) return null
  return i18n._('Lower than the current {hours}. The equipment keeps its reading.', { hours: formatHours(current) })
}

/**
 * The hint under the reading field when it holds the equipment's current
 * reading, put there by the form and not edited, on a date in the past: it
 * is today's reading, and the user should check what the counter showed that
 * day (doc/gui/interventions.md, "Step 2: details", 3) — step 2's rule
 * (pastReadingHint), hoursCurrent marking the untouched prefill. Null in
 * replacement mode.
 */
export function readingHint(form: Pick<InterventionFormValues, 'date' | 'hours' | 'hoursCurrent' | 'replacement'>, now: CalendarDate = today()): string | null {
  if (form.replacement) return null
  return pastReadingHint(form.date, !form.hoursCurrent, form.hoursCurrent ? form.hours : null, now)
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

/**
 * Picks the equipment: its tasks replace the previous one's, and the reading
 * starts at its current one — except on an edit back on the job's own
 * equipment, which gets its stored reading back (doc/gui/interventions.md,
 * "Edit past work").
 */
export function selectEquipment(form: InterventionFormValues, equipmentId: number | null, ctx: InterventionFormContext): void {
  form.equipmentId = equipmentId
  form.taskId = null
  if (form.editOrigin != null && equipmentId === form.editOrigin.equipmentId) {
    form.hours = form.editOrigin.hours
    form.hoursCurrent = false
    return
  }
  form.hours = startingReading(equipmentId, ctx)
  form.hoursCurrent = form.hours != null
}

/**
 * The reading to read again just before the save (lib/readingChanged.ts): the
 * equipment's current one that the form put in the field and the user left, as
 * on an hour-meter replacement or after picking another equipment. A typed
 * reading, and the one a job was logged with, are saved as they are.
 */
export function readingFieldsOf(form: Pick<InterventionFormValues, 'equipmentId' | 'hours' | 'hoursCurrent'>): ReadingField[] {
  if (!form.hoursCurrent || form.equipmentId == null) return []
  return [{ equipmentId: form.equipmentId, shown: form.hours, typed: false }]
}

/** The form once its untouched reading is replaced by the one read again. */
export function withReadingNow(form: InterventionFormValues, hours: number | null): InterventionFormValues {
  return { ...form, hours, hoursCurrent: hours != null }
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
 * Whether the date entered is after the user's today: the form refuses it
 * (doc/gui/interventions.md, "Validation rules"). The API alone accepts it up
 * to today in UTC+14.
 */
export function dateAfterToday(form: Pick<InterventionFormValues, 'date'>): boolean {
  return form.date > today()
}

/**
 * Date always, today at the latest; a task for a standard intervention, and the part's expiry date
 * when it is an expiry task (any date, past included); an equipment and a
 * label for an exceptional one, and both readings for an hour-meter
 * replacement.
 */
export function canSave(form: InterventionFormValues, ctx: InterventionFormContext): boolean {
  if (!form.date || dateAfterToday(form)) return false
  if (form.replacement && (form.hours == null || form.replacement.meterStart == null || form.replacement.meterStart < 0)) return false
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
 * tracks hours and one is entered, 0 included, always for a replacement, and
 * on an edit whenever the form holds one: the field is hidden when the
 * equipment no longer tracks hours, and the PUT replaces the whole row, so
 * the stored reading goes back rather than being erased. The expiry date is
 * sent only for an expiry task. Call only when canSave.
 */
export function toRequest(form: InterventionFormValues, ctx: InterventionFormContext): InterventionRequest {
  const tracksHours = ctx.equipments.find(e => e.id === form.equipmentId)?.tracksHours ?? false
  const common = {
    date: toApiDate(form.date as CalendarDate),
    hoursAt: (tracksHours || form.replacement || form.editId != null) && form.hours != null ? form.hours : undefined,
    location: form.location.trim() || undefined,
    performedBy: form.performedBy.trim() || undefined,
    comments: form.comments.trim() || undefined,
  }
  const interventionInput: InterventionInput = form.isExceptional
    ? { equipmentId: form.equipmentId ?? undefined, exceptionalLabel: form.exceptionalLabel.trim(), ...common, ...(form.replacement && { meterStart: form.replacement.meterStart ?? undefined }) }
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

/**
 * Saves the form. Resolves to null on success, or to the reason it failed, as
 * the backend gives it, or where to check when no answer came.
 */
export async function save(form: InterventionFormValues, ctx: InterventionFormContext, slug: string, api: InterventionSaver): Promise<string | null> {
  const { id, interventionInput } = toRequest(form, ctx)
  try {
    if (id != null) await api.updateIntervention({ id, interventionInput })
    else await api.createIntervention({ slug, interventionInput })
    return null
  } catch (err: unknown) {
    const failure = await writeFailureOf(err)
    if (failure.kind === 'signed-out') return signedOutMessage()
    if (failure.kind === 'unknown') return i18n._('No answer from the server. Check the history before saving again.')
    return failure.reason ?? i18n._('Failed to save job')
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
  return readingDoubt({ edited: source.edit, to: { equipmentId: form.equipmentId, hoursAt: after.hoursAt, date: form.date || undefined } }, ctx)
}

/**
 * What to ask about the reading once the form is saved: which counter it is
 * on, when the form saved the equipment's latest hour-meter replacement; else
 * the doubt an edit leaves (doubtLeftByEdit). Computed before saving; the page
 * checks it against the equipments it reloads (stillAsked).
 */
export function questionAfterSave(
  source: InterventionFormSource,
  form: InterventionFormValues,
  ctx: InterventionFormContext & ReadingDoubtContext,
): ReadingQuestion | null {
  const meterStart = form.replacement?.meterStart
  if (meterStart == null || !form.date) return doubtLeftByEdit(source, form, ctx)
  const others = ctx.interventions.filter(inv => inv.id !== form.editId)
  if (replacementAfter(others, form.equipmentId, form.date)) return doubtLeftByEdit(source, form, ctx)
  const { equipments }: ReadingDoubtContext = ctx
  const eq = equipments.find(e => e.id === form.equipmentId)
  if (eq?.id == null) return null
  return { equipmentId: eq.id, equipmentName: eq.name ?? '', reading: eq.hours ?? null, meterStart, date: form.date }
}

// ── Delete an intervention ──

/** The part of the generated InterventionApi that deleting an intervention goes through. */
export interface InterventionDeleter {
  deleteIntervention(req: { id: number }): Promise<unknown>
}

/**
 * Deletes the intervention. Resolves to the doubt the delete leaves on its
 * equipment's reading (readingDoubt, computed from the data as it was before
 * the delete), or to the message to show: the refusal when it carries a
 * code, "Failed to delete job" otherwise, or that the browser is signed out.
 * Call only for a saved intervention (one with an id).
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
  } catch (err: unknown) {
    return { error: signedOutOr(err, await codedRefusal(err) ?? i18n._('Failed to delete job')) }
  }
}
