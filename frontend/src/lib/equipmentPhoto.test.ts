import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import type { EquipmentPhoto } from '@generated/api/models/EquipmentPhoto'
import type { FileInfo } from '@generated/api/models/FileInfo'
import { uploadPhotos } from '@/lib/photos'
import { choosablePhotos, deletePhotoQuestion, deleteSourcedPhoto, equipmentPhotoUploads, mainPhotoLabel, ownPhotos, photoSourceLine, saveEquipmentPhotoOrder, showsArrange, stopUsingMainPhoto, uploadEquipmentPhoto } from '@/lib/equipmentPhoto'

// The photos of an equipment (doc/gui/photos.md, "Equipment photos"): the main
// one, set and no longer used on its own routes, each saved at once, and the
// photos of the equipment page's grid.

const refused = (error: string, status: number) => new ResponseError(new Response(JSON.stringify({ error }), { status }))

const stored: FileInfo = {
  name: 'stored.png',
  originalName: 'photo.png',
  size: 1,
  mimeType: 'image/png',
  uploadedAt: new Date('2026-01-01T00:00:00Z'),
  url: '/api/equipments/7/photo/stored.png',
  missing: false,
}

describe('uploadEquipmentPhoto', () => {
  it('sets the main photo, and resolves to it', async () => {
    const calls: { id: number, file: Blob }[] = []
    const api = {
      putEquipmentPhoto: async (req: { id: number, file: Blob }) => {
        calls.push(req)
        return stored
      },
    }
    const blob = new Blob(['x'])

    expect(await uploadEquipmentPhoto(blob, 7, api)).toEqual({ photo: stored })
    expect(calls).toEqual([{ id: 7, file: blob }])
  })

  it('resolves to the server\'s reason when the upload is refused', async () => {
    const api = {
      putEquipmentPhoto: async () => { throw refused('only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed', 415) },
    }

    expect(await uploadEquipmentPhoto(new Blob(['x']), 7, api))
      .toEqual({ error: 'only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed' })
  })

  it('falls back to "Could not add the photo" when the refusal gives no reason', async () => {
    const api = {
      putEquipmentPhoto: async () => { throw new Error('network') },
    }

    expect(await uploadEquipmentPhoto(new Blob(['x']), 7, api)).toEqual({ error: 'Could not add the photo' })
  })
})

// Add a photo under the equipment page's grid: a photo of its own, which
// becomes the main one only when it is the first (POST /equipments/{id}/photos).
describe('equipmentPhotoUploads', () => {
  it('adds each photo picked to the equipment\'s own, a refusal not stopping the others', async () => {
    const calls: { id: number, file: Blob }[] = []
    const api = {
      addEquipmentPhoto: async (req: { id: number, file: Blob }) => {
        calls.push(req)
        if (calls.length === 1) throw refused('file exceeds the 10 MB limit', 413)
        return stored
      },
    }
    const a = new Blob(['a'])
    const b = new Blob(['b'])

    expect(await uploadPhotos([a, b], equipmentPhotoUploads(7, api))).toEqual(['file exceeds the 10 MB limit'])
    expect(calls).toEqual([{ id: 7, file: a }, { id: 7, file: b }])
  })
})

describe('stopUsingMainPhoto', () => {
  it('stops using the main photo and resolves to null', async () => {
    const calls: { id: number }[] = []
    const api = {
      deleteEquipmentPhoto: async (req: { id: number }) => { calls.push(req) },
    }

    expect(await stopUsingMainPhoto(7, api)).toBeNull()
    expect(calls).toEqual([{ id: 7 }])
  })

  it('resolves to the message to show when it fails, which does not speak of removing', async () => {
    const api = {
      deleteEquipmentPhoto: async () => { throw new Error('network') },
    }

    expect(await stopUsingMainPhoto(7, api)).toBe('Failed to stop using the main photo')
  })
})

describe('mainPhotoLabel', () => {
  it('offers to stop using the main one, and to use any other, its own or a job\'s', () => {
    expect(mainPhotoLabel({ main: true })).toBe('Stop using as main photo')
    expect(mainPhotoLabel({ main: false })).toBe('Use as main photo')
  })
})

describe('deleteSourcedPhoto', () => {
  const photoOf = (type: 'equipment' | 'task' | 'intervention', id: number): EquipmentPhoto => ({
    ...stored,
    source: { type, id },
    main: false,
  })

  // DELETE /equipments/{id}/photo only unmarks the main photo (#365): a photo
  // of the equipment's own goes by its stored name.
  it('deletes the equipment\'s own photo through the photos route, by its stored name', async () => {
    const calls: { id: number, filename: string }[] = []
    const apis = {
      equipments: { deleteEquipmentPhotoFile: async (req: { id: number, filename: string }) => { calls.push(req) } },
      tasks: { deleteTaskFile: async () => { throw new Error('wrong route') } },
      interventions: { deleteInterventionFile: async () => { throw new Error('wrong route') } },
    }

    expect(await deleteSourcedPhoto(photoOf('equipment', 7), apis)).toBeNull()
    expect(calls).toEqual([{ id: 7, filename: 'stored.png' }])
  })

  it('deletes a task\'s photo through the task route, by its stored name', async () => {
    const calls: { id: number, filename: string }[] = []
    const apis = {
      equipments: { deleteEquipmentPhotoFile: async () => { throw new Error('wrong route') } },
      tasks: { deleteTaskFile: async (req: { id: number, filename: string }) => { calls.push(req) } },
      interventions: { deleteInterventionFile: async () => { throw new Error('wrong route') } },
    }

    expect(await deleteSourcedPhoto(photoOf('task', 3), apis)).toBeNull()
    expect(calls).toEqual([{ id: 3, filename: 'stored.png' }])
  })

  it('deletes an intervention\'s photo through the intervention route, by its stored name', async () => {
    const calls: { id: number, filename: string }[] = []
    const apis = {
      equipments: { deleteEquipmentPhotoFile: async () => { throw new Error('wrong route') } },
      tasks: { deleteTaskFile: async () => { throw new Error('wrong route') } },
      interventions: { deleteInterventionFile: async (req: { id: number, filename: string }) => { calls.push(req) } },
    }

    expect(await deleteSourcedPhoto(photoOf('intervention', 5), apis)).toBeNull()
    expect(calls).toEqual([{ id: 5, filename: 'stored.png' }])
  })

  it('resolves to the message to show when the delete fails', async () => {
    const apis = {
      equipments: { deleteEquipmentPhotoFile: async () => { throw new Error('network') } },
      tasks: { deleteTaskFile: async () => undefined },
      interventions: { deleteInterventionFile: async () => undefined },
    }

    expect(await deleteSourcedPhoto(photoOf('equipment', 7), apis)).toBe('Failed to delete photo')
  })
})

describe('deletePhotoQuestion', () => {
  const own = (name: string, main: boolean): EquipmentPhoto => ({ ...stored, name, main, source: { type: 'equipment', id: 7 } })
  const job: EquipmentPhoto = { ...stored, name: 'job.png', main: false, source: { type: 'task', id: 3 } }
  const plain = 'Delete this photo? This can\'t be undone.'

  it('says the next one becomes the main photo when the main one goes and another of its own is left', () => {
    const main = own('a.png', true)

    expect(deletePhotoQuestion(main, [main, own('b.png', false)]))
      .toBe('Delete this photo? The next one becomes the main photo. This can\'t be undone.')
  })

  it('asks plainly when no photo takes over', () => {
    const main = own('a.png', true)
    const other = own('b.png', false)

    // The only one of its own: a job's photo never takes over.
    expect(deletePhotoQuestion(main, [main, job])).toBe(plain)
    // Not the main one.
    expect(deletePhotoQuestion(other, [main, other])).toBe(plain)
    expect(deletePhotoQuestion(job, [main, job])).toBe(plain)
  })
})

// The chooser "Choose the main photo" offers the photos of the equipment
// page's grid; one missing on the server is left out.
describe('choosablePhotos', () => {
  const photo = (name: string, missing: boolean): EquipmentPhoto => ({ ...stored, name, missing, main: false, source: { type: 'equipment', id: 7 } })

  it('offers every photo of the grid, in its order, but the missing ones', () => {
    const a = photo('a.png', false)
    const job: EquipmentPhoto = { ...photo('job.png', false), source: { type: 'task', id: 3 } }

    expect(choosablePhotos([a, photo('gone.png', true), job])).toEqual([a, job])
    expect(choosablePhotos([photo('gone.png', true)])).toEqual([])
  })
})

// "Arrange the photos" holds one row per photo of the equipment's own, and is
// offered from 2 of them (doc/gui/photos.md, "Order of the photos").
describe('ownPhotos and showsArrange', () => {
  const own = (name: string, missing = false): EquipmentPhoto => ({ ...stored, name, missing, main: false, source: { type: 'equipment', id: 7 } })
  const job: EquipmentPhoto = { ...stored, name: 'job.png', main: false, source: { type: 'task', id: 3 } }

  it('takes the equipment\'s own photos, a missing one included, in their order', () => {
    const b = own('b.png')
    const a = own('a.png', true)

    expect(ownPhotos([b, a, job])).toEqual([b, a])
  })

  it('offers Arrange from 2 photos of its own, jobs\' not counting', () => {
    expect(showsArrange([own('a.png'), own('b.png')])).toBe(true)
    expect(showsArrange([own('a.png'), job, { ...job, name: 'job2.png' }])).toBe(false)
  })
})

// The order is saved by the stored names, every photo of its own once (PUT
// /equipments/{id}/photos/order).
describe('saveEquipmentPhotoOrder', () => {
  it('sends the names in their order and resolves to null', async () => {
    const calls: unknown[] = []
    const api = { orderEquipmentPhotos: async (req: unknown) => { calls.push(req) } }

    expect(await saveEquipmentPhotoOrder(7, ['b.png', 'a.png'], api)).toBeNull()
    expect(calls).toEqual([{ id: 7, orderEquipmentPhotosRequest: { names: ['b.png', 'a.png'] } }])
  })

  it('resolves to the server\'s reason when the photos have changed', async () => {
    const api = { orderEquipmentPhotos: async () => { throw refused('The photos have changed. Close and try again.', 409) } }

    expect(await saveEquipmentPhotoOrder(7, ['a.png'], api)).toBe('The photos have changed. Close and try again.')
  })

  it('falls back to "Failed to save the order" without a reason', async () => {
    const api = { orderEquipmentPhotos: async () => { throw new Error('network') } }

    expect(await saveEquipmentPhotoOrder(7, ['a.png'], api)).toBe('Failed to save the order')
  })
})

// The viewer of the equipment page's Photos part says where each photo comes
// from (doc/gui/photos.md, "Viewer").
describe('photoSourceLine', () => {
  const NOW = new Date('2026-12-25T12:00:00Z')

  it('reads a task\'s photo as the task\'s name, opening the task\'s page', () => {
    expect(photoSourceLine({ type: 'task', id: 12, name: 'Engine oil & filter change' }, NOW))
      .toEqual({ text: 'Engine oil & filter change', taskId: 12 })
  })

  it('reads a past work\'s photo as its name and day, opening its past-work page', () => {
    expect(photoSourceLine({ type: 'intervention', id: 34, name: 'Engine oil & filter change', date: new Date('2026-04-24T00:00:00Z') }, NOW))
      .toEqual({ text: 'Engine oil & filter change, Apr 24', interventionId: 34 })
    // A one-off repair reads its label, with the year of another year.
    expect(photoSourceLine({ type: 'intervention', id: 35, name: 'Hull repair', date: new Date('2025-04-24T00:00:00Z') }, NOW))
      .toEqual({ text: 'Hull repair, Apr 24, 2025', interventionId: 35 })
    // No name to read: the day alone.
    expect(photoSourceLine({ type: 'intervention', id: 36, date: new Date('2026-04-24T00:00:00Z') }, NOW))
      .toEqual({ text: 'Apr 24', interventionId: 36 })
  })

  it('reads the equipment\'s own photo as the equipment\'s name, as plain text', () => {
    expect(photoSourceLine({ type: 'equipment', id: 7, name: 'Main engine' }, NOW))
      .toEqual({ text: 'Main engine' })
  })

  it('says nothing when the source has nothing to read', () => {
    expect(photoSourceLine({ type: 'task', id: 12 }, NOW)).toBeNull()
    expect(photoSourceLine({ type: 'equipment', id: 7 }, NOW)).toBeNull()
  })
})
