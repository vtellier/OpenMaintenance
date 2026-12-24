import type { FileInfo } from '@generated/api/models/FileInfo'
import { extractErrorMessage } from '@/lib/format'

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
 * when it gives none. onProgress runs after each saved photo, with how many
 * are saved and how many were picked.
 */
export async function uploadPhotos(
  files: Blob[],
  owner: PhotoOwner,
  onProgress?: (saved: number, total: number) => void,
): Promise<string[]> {
  const refusals: string[] = []
  let saved = 0
  for (const file of files) {
    try {
      await owner.upload(file)
      saved += 1
      onProgress?.(saved, files.length)
    } catch (err: unknown) {
      refusals.push(await extractErrorMessage(err, 'Could not add the photo'))
    }
  }
  return refusals
}

/**
 * The address of the small copy of a photo, the thumbnail a grid shows
 * (doc/file-storage.md, "Small copies of photos"). The viewer and the
 * download keep the original address.
 */
export function photoThumbnailUrl(url: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}size=small`
}

/** What the Add a photo control says while the chosen photos upload: the photo in flight, among the several chosen. */
export function addingText(adding: { saved: number; total: number }): string {
  return adding.total > 1
    ? `Adding ${Math.min(adding.saved + 1, adding.total)} of ${adding.total}...`
    : 'Adding...'
}

/**
 * Deletes one photo, by its stored file name. Resolves to null on success, or
 * to the message to show: always "Failed to delete photo", whatever the
 * backend says.
 */
export async function deletePhoto(filename: string, owner: PhotoOwner): Promise<string | null> {
  try {
    await owner.remove(filename)
    return null
  } catch {
    return 'Failed to delete photo'
  }
}
