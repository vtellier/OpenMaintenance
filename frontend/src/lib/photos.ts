import { i18n } from '@lingui/core'
import { counted } from '@/lib/durationText'
import { formatNumber } from '@/lib/locale'
import type { FileInfo } from '@generated/api/models/FileInfo'
import { codedRefusal, extractErrorMessage, signedOutMessage } from '@/lib/format'
import { signedOutOr } from '@/lib/writeFailure'
import { refusalReason } from '@/lib/refusals'
import { withQuery } from '@/lib/url'

// The photos of an intervention, in the intervention form once it is saved
// (doc/gui/interventions.md, "Photos"), and of a task, in the task form once
// it is saved (doc/gui/tasks.md, "Photos"). One section for both: the owner,
// and the generated API it lists, uploads and deletes through, is the only
// difference. Each change is saved at once, whatever the form's Save or Cancel.

/** What the photos section needs of its owner: its three photo calls, with the owner's id already in them. */
export interface PhotoOwner {
  list(init?: RequestInit): Promise<FileInfo[]>
  upload(file: Blob): Promise<unknown>
  remove(filename: string): Promise<unknown>
}

/** The parts of the generated InterventionApi the photos go through. */
export interface InterventionPhotoApi {
  listInterventionFiles(req: { id: number }, init?: RequestInit): Promise<FileInfo[]>
  uploadInterventionFile(req: { id: number, file: Blob }): Promise<unknown>
  deleteInterventionFile(req: { id: number, filename: string }): Promise<unknown>
}

/** The parts of the generated TaskApi the photos go through. */
export interface TaskPhotoApi {
  listTaskFiles(req: { id: number }, init?: RequestInit): Promise<FileInfo[]>
  uploadTaskFile(req: { id: number, file: Blob }): Promise<unknown>
  deleteTaskFile(req: { id: number, filename: string }): Promise<unknown>
}

export function interventionPhotos(interventionId: number, api: InterventionPhotoApi): PhotoOwner {
  return {
    list: init => api.listInterventionFiles({ id: interventionId }, init),
    upload: file => api.uploadInterventionFile({ id: interventionId, file }),
    remove: filename => api.deleteInterventionFile({ id: interventionId, filename }),
  }
}

export function taskPhotos(taskId: number, api: TaskPhotoApi): PhotoOwner {
  return {
    list: init => api.listTaskFiles({ id: taskId }, init),
    upload: file => api.uploadTaskFile({ id: taskId, file }),
    remove: filename => api.deleteTaskFile({ id: taskId, filename }),
  }
}

/**
 * Uploads the photos picked, one after another, without stopping at a
 * refusal: the others of the same choice are still added (doc/gui/photos.md,
 * "Photo grid"). Resolves to the reason of each refused photo, in the order
 * they were picked, as the backend gives it, or "Could not add the photo"
 * when it gives none. onProgress runs after each finished photo, saved or
 * refused, with how many are finished and how many were picked.
 */
export async function uploadPhotos(
  files: Blob[],
  owner: Pick<PhotoOwner, 'upload'>,
  onProgress?: (finished: number, total: number) => void,
): Promise<string[]> {
  const refusals: string[] = []
  let finished = 0
  for (const file of files) {
    try {
      await owner.upload(file)
    } catch (err: unknown) {
      refusals.push(await extractErrorMessage(err, i18n._('Could not add the photo')))
    }
    finished += 1
    onProgress?.(finished, files.length)
  }
  return refusals
}

/** The sizes of the copies the server makes of a photo (doc/file-storage.md, "Small copies of photos"). */
export type PhotoCopySize = 'small' | 'medium'

/**
 * The address of a copy of a photo, at the size the screen asks for
 * (doc/file-storage.md, "Small copies of photos"): `small` on rows and the
 * edit form's thumbnail, `medium` on cards, photo grids and the top of the
 * equipment page. The viewer and the download keep the original address.
 */
export function photoThumbnailUrl(url: string, size: PhotoCopySize): string {
  return withQuery(url, 'size', size)
}

/**
 * The number of photos a row of past work shows on the job's picture
 * (doc/gui/photos.md, "Where they show"): the count from 2 photos up, in a
 * pill over the picture's bottom right corner. One photo or none shows
 * nothing. Null when the row shows no pill.
 */
export function photoCountOnPicture(count: number | null | undefined): number | null {
  return count != null && count >= 2 ? count : null
}

/**
 * What a screen reader hears for the pill's number (doc/gui/photos.md,
 * "Where they show"): the row's name says "2 photos", not a bare "2".
 */
export function photoCountWords(count: number): string {
  return i18n._('{count, plural, one {{amount} photo} other {{amount} photos}}', counted(count))
}

/** What the Add a photo control says while the chosen photos upload: the photo in flight, among the several chosen. */
export function addingText(adding: { finished: number; total: number }): string {
  return adding.total > 1
    ? i18n._('Adding {current} of {total}...', { current: formatNumber(Math.min(adding.finished + 1, adding.total)), total: formatNumber(adding.total) })
    : i18n._('Adding...')
}

/**
 * The alt text of a photo: what it belongs to, not its file name
 * (doc/gui/design.md, "Accessibility": "Every photo has a text: what it
 * belongs to"). The file name stays on the Download.
 */
export function photoAltText(index: number, ownerName: string): string {
  const number = formatNumber(index + 1)
  return ownerName ? i18n._('Photo {number} of {ownerName}', { number, ownerName }) : i18n._('Photo {number}', { number })
}

/**
 * Deletes one photo, by its stored file name. Resolves to null on success, or
 * to the message to show: the refusal when it carries a code, "Failed to
 * delete photo" otherwise, or that the browser is signed out.
 */
export async function deletePhoto(filename: string, owner: PhotoOwner): Promise<string | null> {
  try {
    await owner.remove(filename)
    return null
  } catch (err: unknown) {
    return signedOutOr(err, await codedRefusal(err) ?? i18n._('Failed to delete photo'))
  }
}

/**
 * Where the viewed photo is among the grid's, "2 of 5" (doc/gui/photos.md,
 * "Viewer"). Null for a single photo: there is nowhere to go, so the viewer
 * shows no position and no Previous or Next.
 */
export function viewerPositionText(index: number, total: number): string | null {
  return total > 1 ? i18n._('{position} of {total}', { position: formatNumber(index + 1), total: formatNumber(total) }) : null
}

/**
 * What a one-finger drag on the viewer's photo means (doc/gui/photos.md,
 * "Viewer"): a horizontal drag of more than 50 px goes to the next photo
 * (dragged left) or the previous one (dragged right). A shorter or mostly
 * vertical drag stays on the same photo, and so does any drag while the
 * photo is zoomed: it pans the photo instead. Resolves to the step to add
 * to the viewed index: 1, -1, or 0.
 */
export function swipeStep(dx: number, dy: number, zoomed = false): number {
  if (zoomed) return 0
  return Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : -1) : 0
}

/** What making a photo the main one by its address came to: the main photo's stored name, or the reason. */
export type SetMainPhotoResult = { kind: 'ok', name: string } | { kind: 'error', message: string }

/**
 * Makes a photo the equipment's main one, named by its address, through the
 * JSON `from` body of PUT /equipments/{id}/photo (doc/file-storage.md,
 * "Equipment photos"): one of the equipment's own is only marked, a task's or
 * an intervention's is copied, once, so deleting the original later changes
 * nothing. The bytes never go through the browser. The generated client only
 * sends the multipart form, so the call goes through fetch. Resolves to 'ok'
 * with the stored name of the main photo, to the server's reason (or "Could
 * not use the photo" when it gives none) on a refusal, and on a 401 to the
 * signed-out message, as any write.
 */
export async function setMainPhotoFrom(
  endpoint: string,
  photoUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<SetMainPhotoResult> {
  let response: Response
  try {
    response = await fetchFn(endpoint, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: photoUrl }),
    })
    if (response.ok) return { kind: 'ok', name: (await response.json()).name }
  } catch {
    return { kind: 'error', message: i18n._('Could not use the photo') }
  }
  if (response.status === 401) return { kind: 'error', message: signedOutMessage() }
  try {
    const reason = refusalReason(await response.json())
    if (reason !== null) return { kind: 'error', message: reason }
  } catch { /* no reason given */ }
  return { kind: 'error', message: i18n._('Could not use the photo') }
}
