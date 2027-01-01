import { i18n } from '@lingui/core'
import { counted } from '@/lib/durationText'
import { formatNumber } from '@/lib/locale'
import type { FileInfo } from '@generated/api/models/FileInfo'
import type { InterventionBatchResult } from '@generated/api/models/InterventionBatchResult'
import type { InterventionInput } from '@generated/api/models/InterventionInput'
import type { CalendarDate } from '@/lib/calendar-date'
import { toApiDate } from '@/lib/calendar-date'
import { signedOutMessage } from '@/lib/format'
import type { LogWorkEntry } from '@/lib/logWorkStep1'
import { hourMeterEquipments, jobEquipmentId, jobKey } from '@/lib/logWorkStep2'
import type { LogWorkDetailsValues, LogWorkJob } from '@/lib/logWorkStep2'
import { backHref } from '@/lib/navigation'
import type { ReadingField } from '@/lib/readingChanged'
import type { EquipmentRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'
import { writeFailureOf } from '@/lib/writeFailure'

// The rules of Log work's save (doc/gui/interventions.md, "Saving";
// doc/data-model.md, "Logging several jobs"): the batch's jobs built from
// step 2's values, the batch saved all or nothing with a refusal that names
// the refused job, then the photos sent once each and copied to the other
// jobs, a failed photo kept for Try again with the reason it was refused, Try
// again sending only what a job does not have yet — told by the upload key
// the browser made when the photo was chosen (#363), not by downloading the
// stored bytes —, and the words of the result. Pages only render them.

/** A photo picked on step 2, kept on the page until the save. */
export interface PickedPhoto {
  file: File
  /** The local address the page shows it at, made when it was picked. */
  url: string
  /** The random key made when the photo was chosen (#363). */
  key: string
}

/** A photo the save still owes the jobs: not sent, or sent to the first job only. */
export interface PendingPhoto {
  file: Blob
  /** The random key made when the photo was chosen (#363), sent as upload_key. */
  key: string
  /** The stored name once the upload to the first job succeeded, so a retry copies without uploading again. */
  uploadedName?: string
  /** Set once sending it failed: an answer may have been lost, so it is sent again only where it is not. */
  tried?: boolean
  /** Why it was refused, when that is known. */
  reason?: string
}

/**
 * A random key for a chosen photo (#363): 32 hex characters from
 * crypto.getRandomValues, which works over plain HTTP unlike
 * crypto.randomUUID and crypto.subtle, which need a secure context.
 */
export function randomUploadKey(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

/** The part of the generated InterventionApi the batch saves through. */
export interface LogWorkBatchApi {
  createInterventionBatch(req: { slug: string, interventionBatchInput: { interventions: InterventionInput[] } }): Promise<InterventionBatchResult>
}

/** The part of the generated InterventionApi the photos go through. */
export interface LogWorkPhotoApi {
  listInterventionFiles(req: { id: number }): Promise<Pick<FileInfo, 'name' | 'size' | 'url' | 'uploadKey'>[]>
  uploadInterventionFile(req: { id: number, file: Blob, uploadKey?: string }): Promise<{ name: string }>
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

/**
 * Step 2's hour-meter fields, to read again just before the save
 * (lib/readingChanged.ts): one per equipment that tracks hours, typed when the
 * user entered or cleared it, else holding the prefilled reading.
 */
export function readingFieldsOf(jobs: LogWorkJob[], values: LogWorkDetailsValues, equipments: EquipmentRow[]): ReadingField[] {
  return hourMeterEquipments(jobs, equipments).flatMap(eq =>
    (eq.id == null ? [] : [{ equipmentId: eq.id, shown: eq.hours ?? null, typed: eq.id in values.hours }]))
}

/** The answer of the batch: the jobs saved, or the refusal with the refused job's place in the list, from 0. */
export type BatchSave =
  | { kind: 'saved', result: InterventionBatchResult }
  | { kind: 'refused', index: number | null, reason: string }

/**
 * Saves the jobs in one request, all or nothing (doc/data-model.md, "Logging
 * several jobs"). Resolves to the batch's answer, or to the refusal: the
 * server's reason and the refused job's place when the answer names it, null
 * when the list itself was refused or it is not known whether it was saved.
 */
export async function saveBatch(slug: string, interventions: InterventionInput[], api: LogWorkBatchApi): Promise<BatchSave> {
  try {
    const result = await api.createInterventionBatch({ slug, interventionBatchInput: { interventions } })
    return { kind: 'saved', result }
  } catch (err: unknown) {
    return { kind: 'refused', ...(await batchRefusalOf(err)) }
  }
}

/** The reason of a failed batch, and the refused job's place when the answer carries it. */
async function batchRefusalOf(err: unknown): Promise<{ index: number | null, reason: string }> {
  const failure = await writeFailureOf(err)
  if (failure.kind === 'signed-out') return { index: null, reason: signedOutMessage }
  if (failure.kind === 'unknown') return { index: null, reason: i18n._('No answer from the server. Check the history before saving again.') }
  return { index: failure.index, reason: failure.reason ?? i18n._('Failed to save the jobs') }
}

/**
 * Sends the photos once the jobs are saved (doc/gui/interventions.md,
 * "Saving"): each uploaded once to the first job with its upload key, then
 * copied to the other jobs by the server, so every job ends with its own
 * file. A photo that fails does not undo the jobs: it is collected, with the
 * stored name when its upload succeeded and the reason when it was refused.
 * Resolves to the photos still not on every job. Sent again, as by Try
 * again, a collected photo goes only where it is not: its upload or its copy
 * may have gone through with the answer lost, so what each job has is read
 * first — by the upload key (#363), never by downloading the stored bytes.
 */
export async function sendPhotos(
  photos: PendingPhoto[],
  interventionIds: number[],
  api: LogWorkPhotoApi,
): Promise<PendingPhoto[]> {
  const [first, ...rest] = interventionIds
  if (first === undefined) return [...photos]
  const failed: PendingPhoto[] = []
  for (const photo of photos) {
    let name = photo.uploadedName
    let missing = rest
    try {
      if (photo.tried) {
        name ??= await storedNameOf(photo.key, first, api)
        missing = []
        for (const id of rest) {
          if (await storedNameOf(photo.key, id, api) === undefined) missing.push(id)
        }
      }
      if (name === undefined) {
        const uploaded = await api.uploadInterventionFile({ id: first, file: photo.file, uploadKey: photo.key })
        name = uploaded.name
      }
      if (missing.length > 0) {
        await api.copyInterventionFile({ id: first, filename: name, interventionFileCopyInput: { interventionIds: missing } })
      }
    } catch (err: unknown) {
      failed.push({ file: photo.file, key: photo.key, uploadedName: name, tried: true, reason: await photoRefusalOf(err) })
    }
  }
  return failed
}

/**
 * The stored name of the photo among a job's files, undefined when the job
 * does not have it. Told by the upload key (#363): the list answer carries
 * it, so no stored photo is downloaded.
 */
async function storedNameOf(key: string, interventionId: number, api: LogWorkPhotoApi): Promise<string | undefined> {
  const files = await api.listInterventionFiles({ id: interventionId })
  for (const file of files) {
    if (file.uploadKey === key) return file.name
  }
  return undefined
}

/** Why a photo was not added: the server's reason, or that the browser is signed out; none when the server gives none or nothing answers. */
async function photoRefusalOf(err: unknown): Promise<string | undefined> {
  const failure = await writeFailureOf(err)
  if (failure.kind === 'signed-out') return signedOutMessage
  return failure.kind === 'refused' ? failure.reason ?? undefined : undefined
}

/** The reasons the result shows under its count of failed photos, each said once. */
export function photoFailureReasons(failed: PendingPhoto[]): string[] {
  return [...new Set(failed.flatMap(photo => (photo.reason === undefined ? [] : [photo.reason])))]
}

/** What the result says when photos failed: "1 photo could not be added". */
export function photoFailureText(count: number): string {
  return count === 1 ? '1 photo could not be added' : `${formatNumber(count)} photos could not be added`
}

/** The result's title: "3 jobs logged". */
export function resultTitle(count: number): string {
  return i18n._('{count, plural, one {{amount} job logged} other {{amount} jobs logged}}', counted(count))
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
