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
 * Uploads the photos picked, one after the other, stopping at the first one
 * refused. Resolves to null once all are saved, or to the reason the first
 * refusal gives, as the backend gives it (#129).
 */
export async function uploadPhotos(files: Blob[], owner: PhotoOwner): Promise<string | null> {
  try {
    for (const file of files) await owner.upload(file)
    return null
  } catch (err: unknown) {
    return extractErrorMessage(err, 'Failed to upload photo')
  }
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
