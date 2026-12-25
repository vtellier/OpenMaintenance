import type { InterventionBatchResult } from '@generated/api/models/InterventionBatchResult'
import type { InterventionInput } from '@generated/api/models/InterventionInput'
import type { CalendarDate } from '@/lib/calendar-date'
import { toApiDate } from '@/lib/calendar-date'
import { responseOf } from '@/lib/format'
import type { LogWorkEntry } from '@/lib/logWorkStep1'
import { jobEquipmentId, jobKey } from '@/lib/logWorkStep2'
import type { LogWorkDetailsValues, LogWorkJob } from '@/lib/logWorkStep2'
import { backHref } from '@/lib/navigation'
import type { EquipmentRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'

// The rules of Log work's save (doc/gui/interventions.md, "Saving";
// doc/data-model.md, "Logging several jobs"): the batch's jobs built from
// step 2's values, the batch saved all or nothing with a refusal that names
// the refused job, then the photos sent once each and copied to the other
// jobs, a failed photo kept for Try again, and the words of the result.
// Pages only render them.

/** A photo picked on step 2, kept on the page until the save. */
export interface PickedPhoto {
  file: File
  /** The local address the page shows it at, made when it was picked. */
  url: string
}

/** A photo the save still owes the jobs: not sent, or sent to the first job only. */
export interface PendingPhoto {
  file: Blob
  /** The stored name once the upload to the first job succeeded, so a retry copies without uploading again. */
  uploadedName?: string
}

/** The part of the generated InterventionApi the batch saves through. */
export interface LogWorkBatchApi {
  createInterventionBatch(req: { slug: string, interventionBatchInput: { interventions: InterventionInput[] } }): Promise<InterventionBatchResult>
}

/** The part of the generated InterventionApi the photos go through. */
export interface LogWorkPhotoApi {
  uploadInterventionFile(req: { id: number, file: Blob }): Promise<{ name: string }>
  copyInterventionFile(req: { id: number, filename: string, interventionFileCopyInput: { interventionIds: number[] } }): Promise<unknown>
}

/**
 * The batch's jobs, one input per job in the jobs' order, built from step 2's
 * values (doc/gui/interventions.md, "Step 2: details", "What each job gets"):
 * the date, the reading of its equipment — the one entered, else the
 * prefilled current one, and none for a cleared field or an equipment that
 * does not track hours —, the new expiry date of an expiry task, the place,
 * the name, and its own comment followed by the common one, on a new line.
 * Call only when canSaveDetails: the date and the expiry dates are filled.
 */
export function batchInputOf(jobs: LogWorkJob[], values: LogWorkDetailsValues, equipments: EquipmentRow[]): InterventionInput[] {
  const byId = new Map(equipments.map(e => [e.id, e]))
  return jobs.map(job => {
    const equipmentId = jobEquipmentId(job)
    const equipment = equipmentId == null ? undefined : byId.get(equipmentId)
    // An equipment absent from values.hours keeps its prefilled reading,
    // untouched; a present null is a field the user cleared, which logs no reading.
    const entered = equipmentId != null && equipmentId in values.hours ? values.hours[equipmentId] : undefined
    const reading = entered === undefined ? equipment?.hours ?? null : entered
    const own = (values.jobComments[jobKey(job)] ?? '').trim()
    const common = values.comment.trim()
    const comments = [own, common].filter(part => part !== '').join('\n')
    const shared = {
      date: toApiDate(values.date as CalendarDate),
      hoursAt: equipment?.tracksHours === true && reading != null ? reading : undefined,
      location: values.place.trim() || undefined,
      performedBy: values.doneBy.trim() || undefined,
      comments: comments === '' ? undefined : comments,
    }
    if (job.kind === 'one-off') {
      return { equipmentId: job.equipmentId ?? undefined, exceptionalLabel: job.label, ...shared }
    }
    const task = job.task
    const enteredExpiry = task.id != null ? values.expiryDates[task.id] ?? '' : ''
    return {
      taskId: task.id ?? undefined,
      ...shared,
      expiryDate: task.kind === 'expiry' && enteredExpiry !== '' ? toApiDate(enteredExpiry) : undefined,
    }
  })
}

/** The answer of the batch: the jobs saved, or the refusal with the refused job's place in the list, from 0. */
export type BatchSave =
  | { kind: 'saved', result: InterventionBatchResult }
  | { kind: 'refused', index: number | null, reason: string }

/**
 * Saves the jobs in one request, all or nothing (doc/data-model.md, "Logging
 * several jobs"). Resolves to the batch's answer, or to the refusal: the
 * server's reason and the refused job's place when the answer names it, null
 * when the list itself was refused or nothing answers.
 */
export async function saveBatch(slug: string, interventions: InterventionInput[], api: LogWorkBatchApi): Promise<BatchSave> {
  try {
    const result = await api.createInterventionBatch({ slug, interventionBatchInput: { interventions } })
    return { kind: 'saved', result }
  } catch (err: unknown) {
    return { kind: 'refused', ...(await batchRefusalOf(err)) }
  }
}

/** The reason of a refused batch, and the refused job's place when the answer carries it. */
async function batchRefusalOf(err: unknown): Promise<{ index: number | null, reason: string }> {
  const response = responseOf(err)
  // No answer at all: the save may have gone through before the connection
  // dropped, so a second Save could log the jobs twice. Say to check the
  // history first.
  if (response === null) {
    return { index: null, reason: 'No answer from the server. Check the history before saving again.' }
  }
  try {
    const body = await response.json() as { error?: unknown, index?: unknown }
    if (typeof body?.error === 'string') {
      return { index: typeof body.index === 'number' ? body.index : null, reason: body.error }
    }
  } catch { /* no reason given */ }
  return { index: null, reason: 'Failed to save the jobs' }
}

/**
 * Sends the photos once the jobs are saved (doc/gui/interventions.md,
 * "Saving"): each uploaded once to the first job, then copied to the other
 * jobs by the server, so every job ends with its own file. A photo that
 * fails does not undo the jobs: it is collected, with the stored name when
 * its upload succeeded, so Try again sends only what is missing. Resolves to
 * the photos still not on every job.
 */
export async function sendPhotos(photos: PendingPhoto[], interventionIds: number[], api: LogWorkPhotoApi): Promise<PendingPhoto[]> {
  const [first, ...rest] = interventionIds
  if (first === undefined) return [...photos]
  const failed: PendingPhoto[] = []
  for (const photo of photos) {
    let name = photo.uploadedName
    try {
      if (name === undefined) {
        const uploaded = await api.uploadInterventionFile({ id: first, file: photo.file })
        name = uploaded.name
      }
      if (rest.length > 0) {
        await api.copyInterventionFile({ id: first, filename: name, interventionFileCopyInput: { interventionIds: rest } })
      }
    } catch {
      failed.push(name === undefined ? photo : { ...photo, uploadedName: name })
    }
  }
  return failed
}

/** What the result says when photos failed: "1 photo could not be added". */
export function photoFailureText(count: number): string {
  return count === 1 ? '1 photo could not be added' : `${count} photos could not be added`
}

/** The result's title: "3 jobs logged". */
export function resultTitle(count: number): string {
  return count === 1 ? '1 job logged' : `${count} jobs logged`
}

/**
 * Where Done returns: the page Log work was opened from (doc/gui/
 * interventions.md, "The result"). A task page and a card of Home open the
 * same `?task=` address, so the referrer says which of the two it was, read
 * as Back reads it (doc/gui/navigation.md, "Pages below a section"): Home
 * for a card, the task page otherwise, and the task page when no referrer
 * names the opener. An equipment page's `?equipment=` returns to the
 * equipment page, and the navigation's plain address to Home.
 */
export function doneDestination(slug: string, entry: LogWorkEntry, referrer: string, origin: string): string {
  const home = spacePath(slug, '/')
  if (entry.taskId !== null) {
    const opened = backHref(referrer, origin, '').split('?')[0]
    return opened === home ? home : spacePath(slug, `/tasks/${entry.taskId}`)
  }
  if (entry.equipmentId !== null) return spacePath(slug, `/equipments/${entry.equipmentId}`)
  return home
}
