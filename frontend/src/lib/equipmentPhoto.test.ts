import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import type { EquipmentPhoto } from '@generated/api/models/EquipmentPhoto'
import type { FileInfo } from '@generated/api/models/FileInfo'
import { canUseAsEquipmentPhoto, deleteSourcedPhoto, photoSourceLine, removeEquipmentPhoto, uploadEquipmentPhoto } from '@/lib/equipmentPhoto'

// The photo of an equipment (doc/gui/photos.md, "Equipment photo"): set,
// changed and removed on its own routes, each saved at once, and copied from
// one of its task's or intervention's photos in the viewer.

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
  it('sets the photo, replacing the one there is, and resolves to it', async () => {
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

describe('removeEquipmentPhoto', () => {
  it('removes the photo and resolves to null', async () => {
    const calls: { id: number }[] = []
    const api = {
      deleteEquipmentPhoto: async (req: { id: number }) => { calls.push(req) },
    }

    expect(await removeEquipmentPhoto(7, api)).toBeNull()
    expect(calls).toEqual([{ id: 7 }])
  })

  it('resolves to the message to show when the removal fails', async () => {
    const api = {
      deleteEquipmentPhoto: async () => { throw new Error('network') },
    }

    expect(await removeEquipmentPhoto(7, api)).toBe('Failed to remove the photo')
  })
})

describe('canUseAsEquipmentPhoto', () => {
  it('offers the copy for a task\'s or an intervention\'s photo, not for the equipment\'s own', () => {
    expect(canUseAsEquipmentPhoto({ source: { type: 'task', id: 3 } })).toBe(true)
    expect(canUseAsEquipmentPhoto({ source: { type: 'intervention', id: 4 } })).toBe(true)
    expect(canUseAsEquipmentPhoto({ source: { type: 'equipment', id: 7 } })).toBe(false)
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
      .toEqual({ text: 'Engine oil & filter change, 24 Apr', interventionId: 34 })
    // A one-off repair reads its label, with the year of another year.
    expect(photoSourceLine({ type: 'intervention', id: 35, name: 'Hull repair', date: new Date('2025-04-24T00:00:00Z') }, NOW))
      .toEqual({ text: 'Hull repair, 24 Apr 2025', interventionId: 35 })
    // No name to read: the day alone.
    expect(photoSourceLine({ type: 'intervention', id: 36, date: new Date('2026-04-24T00:00:00Z') }, NOW))
      .toEqual({ text: '24 Apr', interventionId: 36 })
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
