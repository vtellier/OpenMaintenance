import type { EquipmentPhoto } from '@generated/api/models/EquipmentPhoto'
import type { FileInfo } from '@generated/api/models/FileInfo'
import type { PhotoSource } from '@generated/api/models/PhotoSource'
import { formatCalendarDate, fromApiDate } from '@/lib/calendar-date'
import { extractErrorMessage } from '@/lib/format'
import { signedOutOr } from '@/lib/writeFailure'

// The photo of an equipment (doc/gui/photos.md, "Equipment photo"): one photo
// per equipment, used wherever the equipment is shown, with the emoji standing
// in without one. It is set, changed and removed on its own routes, each saved
// at once — Add its photo on the equipment page and in the edit form, Change
// and Remove in the edit form — and the viewer of the page's Photos part copies
// one of its task's or intervention's photos as it (copyAsEquipmentPhoto, in
// photos.ts) and deletes a photo from where it comes from.

/** The part of the generated EquipmentApi the equipment's photo is set through. */
export interface EquipmentPhotoSetter {
  putEquipmentPhoto(req: { id: number, file: Blob }): Promise<FileInfo>
}

/** What setting the equipment's photo came to: the photo set, or the reason it was refused. */
export type EquipmentPhotoSet = { photo: FileInfo } | { error: string }

/**
 * Sets the equipment's photo, replacing the one there is (PUT
 * /equipments/{id}/photo, doc/file-storage.md, "Equipment photo"). Resolves to
 * the photo set, or to the server's reason — "Could not add the photo" when it
 * gives none.
 */
export async function uploadEquipmentPhoto(file: Blob, equipmentId: number, api: EquipmentPhotoSetter): Promise<EquipmentPhotoSet> {
  try {
    return { photo: await api.putEquipmentPhoto({ id: equipmentId, file }) }
  } catch (err: unknown) {
    return { error: await extractErrorMessage(err, 'Could not add the photo') }
  }
}

/** The part of the generated EquipmentApi the equipment's photo is removed through. */
export interface EquipmentPhotoRemover {
  deleteEquipmentPhoto(req: { id: number }): Promise<unknown>
}

/**
 * Removes the equipment's photo (DELETE /equipments/{id}/photo). Resolves to
 * null on success, or to the message to show: "Failed to remove the photo"
 * whatever the backend says, or that the browser is signed out.
 */
export async function removeEquipmentPhoto(equipmentId: number, api: EquipmentPhotoRemover): Promise<string | null> {
  try {
    await api.deleteEquipmentPhoto({ id: equipmentId })
    return null
  } catch (err: unknown) {
    return signedOutOr(err, 'Failed to remove the photo')
  }
}

/**
 * Whether the viewer of the equipment page's Photos part offers Use as the
 * equipment's photo for this photo: only a task's or an intervention's photo
 * can be copied — the backend refuses anything else ("Photo not found on this
 * equipment") — and the equipment's own photo already is it.
 */
export function canUseAsEquipmentPhoto(photo: Pick<EquipmentPhoto, 'source'>): boolean {
  return photo.source.type !== 'equipment'
}

/** The parts of the generated APIs a photo of the page's grid is deleted through, chosen by its source. */
export interface SourcedPhotoDeleter {
  equipments: { deleteEquipmentPhotoFile(req: { id: number, filename: string }): Promise<unknown> }
  tasks: { deleteTaskFile(req: { id: number, filename: string }): Promise<unknown> }
  interventions: { deleteInterventionFile(req: { id: number, filename: string }): Promise<unknown> }
}

/**
 * Deletes one photo of the equipment page's grid from where it comes from —
 * the equipment's own photo, a task's or an intervention's (doc/gui/photos.md,
 * "Viewer": Delete photo). Resolves to null on success, or to the message to
 * show: "Failed to delete photo" whatever the backend says, or that the
 * browser is signed out.
 */
export async function deleteSourcedPhoto(photo: EquipmentPhoto, apis: SourcedPhotoDeleter): Promise<string | null> {
  try {
    switch (photo.source.type) {
      case 'equipment':
        await apis.equipments.deleteEquipmentPhotoFile({ id: photo.source.id, filename: photo.name })
        break
      case 'task':
        await apis.tasks.deleteTaskFile({ id: photo.source.id, filename: photo.name })
        break
      case 'intervention':
        await apis.interventions.deleteInterventionFile({ id: photo.source.id, filename: photo.name })
        break
    }
    return null
  } catch (err: unknown) {
    return signedOutOr(err, 'Failed to delete photo')
  }
}

/** What the viewer reads of where a photo comes from (doc/gui/photos.md, "Viewer"). */
export interface PhotoSourceLine {
  /** The text, e.g. "Engine oil & filter change, 24 Apr". */
  text: string
  /** The id of the task whose page the text opens; absent when the text is plain. */
  taskId?: number
  /** The id of the intervention whose past-work page the text opens; absent when the text is plain. */
  interventionId?: number
}

/**
 * Where a photo of the equipment page's grid comes from, as the viewer says
 * it (doc/gui/photos.md, "Viewer": "each photo says where it comes from":
 * "Engine oil & filter change, 24 Apr", which opens that page). A task's
 * photo reads the task's name and opens the task's page; a past work's photo
 * reads its name and day and opens its past-work page (#324); the equipment's
 * own photo reads the equipment's name as plain text, the page it would open
 * being the one already open. Null when the source has nothing to read.
 */
export function photoSourceLine(source: PhotoSource, now: Date = new Date()): PhotoSourceLine | null {
  switch (source.type) {
    case 'task':
      return source.name ? { text: source.name, taskId: source.id } : null
    case 'intervention': {
      const date = formatCalendarDate(fromApiDate(source.date), now)
      const text = source.name ? (date ? source.name + ', ' + date : source.name) : date
      return text ? { text, interventionId: source.id } : null
    }
    case 'equipment':
      return source.name ? { text: source.name } : null
  }
}
