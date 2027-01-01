import { i18n } from '@lingui/core'
import type { EquipmentPhoto } from '@generated/api/models/EquipmentPhoto'
import type { FileInfo } from '@generated/api/models/FileInfo'
import type { PhotoSource } from '@generated/api/models/PhotoSource'
import { fromApiDate } from '@/lib/calendar-date'
import { formatCalendarDate } from '@/lib/locale'
import { codedRefusal, extractErrorMessage } from '@/lib/format'
import type { PhotoOwner } from '@/lib/photos'
import { signedOutOr } from '@/lib/writeFailure'

// The photos of an equipment (doc/gui/photos.md, "Equipment photos"): any
// number of its own, in an order, at most one of them its main photo, used
// wherever the equipment is shown, with the emoji standing in without one.
// Each choice is saved at once. A photo of one of its task's or intervention's
// is made the main one by copying it (setMainPhotoFrom, in photos.ts).

/** The part of the generated EquipmentApi the main photo is uploaded through. */
export interface EquipmentPhotoSetter {
  putEquipmentPhoto(req: { id: number, file: Blob }): Promise<FileInfo>
}

/** What setting the main photo came to: the photo set, or the reason it was refused. */
export type EquipmentPhotoSet = { photo: FileInfo } | { error: string }

/**
 * Uploads a photo and makes it the main one; the others are kept (PUT
 * /equipments/{id}/photo, doc/file-storage.md, "Equipment photos"). Resolves to
 * the photo set, or to the server's reason — "Could not add the photo" when it
 * gives none.
 */
export async function uploadEquipmentPhoto(file: Blob, equipmentId: number, api: EquipmentPhotoSetter): Promise<EquipmentPhotoSet> {
  try {
    return { photo: await api.putEquipmentPhoto({ id: equipmentId, file }) }
  } catch (err: unknown) {
    return { error: await extractErrorMessage(err, i18n._('Could not add the photo')) }
  }
}

/** The part of the generated EquipmentApi a photo of the equipment's own is added through. */
export interface EquipmentPhotoAdder {
  addEquipmentPhoto(req: { id: number, file: Blob }): Promise<unknown>
}

/**
 * Where Add a photo sends the photos picked on the equipment page: the
 * equipment's own, at the end of their order (POST /equipments/{id}/photos).
 */
export function equipmentPhotoUploads(equipmentId: number, api: EquipmentPhotoAdder): Pick<PhotoOwner, 'upload'> {
  return { upload: file => api.addEquipmentPhoto({ id: equipmentId, file }) }
}

/** The part of the generated EquipmentApi the main photo is no longer used through. */
export interface MainPhotoUnmarker {
  deleteEquipmentPhoto(req: { id: number }): Promise<unknown>
}

/**
 * Stops using the main photo, which is kept among the equipment's photos
 * (DELETE /equipments/{id}/photo). Resolves to null on success, or to the
 * message to show: the refusal when it carries a code, "Failed to stop using
 * the main photo" otherwise, or that the browser is signed out.
 */
export async function stopUsingMainPhoto(equipmentId: number, api: MainPhotoUnmarker): Promise<string | null> {
  try {
    await api.deleteEquipmentPhoto({ id: equipmentId })
    return null
  } catch (err: unknown) {
    return signedOutOr(err, await codedRefusal(err) ?? i18n._('Failed to stop using the main photo'))
  }
}

/**
 * The first item of the viewer's ⋯ on the equipment page (doc/gui/photos.md,
 * "Viewer"): every photo can be made the main one, and the main one can stop
 * being it.
 */
export function mainPhotoLabel(photo: Pick<EquipmentPhoto, 'main'>): string {
  return photo.main ? i18n._('Stop using as main photo') : i18n._('Use as main photo')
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
 * show: the refusal when it carries a code, "Failed to delete photo"
 * otherwise, or that the browser is signed out.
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
    return signedOutOr(err, await codedRefusal(err) ?? i18n._('Failed to delete photo'))
  }
}

/**
 * The question before a photo of the page's grid is deleted
 * (doc/gui/photos.md, "Viewer"). It says that the next one becomes the main
 * photo only when that will happen: the main one goes, and the equipment has
 * another photo of its own.
 */
export function deletePhotoQuestion(photo: EquipmentPhoto, photos: EquipmentPhoto[]): string {
  const takenOver = photo.main && ownPhotos(photos).some(p => p.name !== photo.name)
  return takenOver
    ? i18n._('Delete this photo? The next one becomes the main photo. This can\'t be undone.')
    : i18n._('Delete this photo? This can\'t be undone.')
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
      const text = source.name && date ? i18n._('{name}, {date}', { name: source.name, date }) : source.name || date
      return text ? { text, interventionId: source.id } : null
    }
    case 'equipment':
      return source.name ? { text: source.name } : null
  }
}

/**
 * The photos "Choose the main photo" offers (doc/gui/photos.md, "The
 * chooser"): the equipment page's grid, in its order, a photo missing on the
 * server left out. With none, "Add its photo" and "Change" open the file picker.
 */
export function choosablePhotos(photos: EquipmentPhoto[]): EquipmentPhoto[] {
  return photos.filter(p => !p.missing)
}

/** The equipment's own photos among the grid's, in their order: the ones that can be arranged. */
export function ownPhotos(photos: EquipmentPhoto[]): EquipmentPhoto[] {
  return photos.filter(p => p.source.type === 'equipment')
}

/** Whether "Arrange" stands beside the title Photos: from 2 photos of its own (doc/gui/photos.md, "Order of the photos"). */
export function showsArrange(photos: EquipmentPhoto[]): boolean {
  return ownPhotos(photos).length >= 2
}

/** The part of the generated EquipmentApi the order of the photos is saved through. */
export interface EquipmentPhotoOrderer {
  orderEquipmentPhotos(req: { id: number, orderEquipmentPhotosRequest: { names: string[] } }): Promise<unknown>
}

/**
 * Saves the order of the equipment's own photos, named by their stored names
 * (PUT /equipments/{id}/photos/order). Resolves to null on success, or to the
 * server's reason, as when the photos have changed meanwhile.
 */
export async function saveEquipmentPhotoOrder(equipmentId: number, names: string[], api: EquipmentPhotoOrderer): Promise<string | null> {
  try {
    await api.orderEquipmentPhotos({ id: equipmentId, orderEquipmentPhotosRequest: { names } })
    return null
  } catch (err: unknown) {
    return extractErrorMessage(err, i18n._('Failed to save the order'))
  }
}
