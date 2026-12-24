import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import { addingText, deletePhoto, interventionPhotos, photoThumbnailUrl, taskPhotos, uploadPhotos } from '@/lib/photos'

// The photos of an intervention (doc/gui/interventions.md, "Photos") and of a
// task (doc/gui/tasks.md, "Photos"): one section, whose owner is the only
// difference. Each rule runs for both owners.

const refused = (error: string, status: number) => new ResponseError(new Response(JSON.stringify({ error }), { status }))

/** Both owners, each over a fake of its generated client's three photo methods. */
function fakeOwners(failUploadAt?: number, uploadFailure: Error = new Error('network'), deleteFailure?: Error) {
  const uploads: { id: number, file: Blob }[] = []
  const deletes: { id: number, filename: string }[] = []
  const list = async () => []
  const upload = async (req: { id: number, file: Blob }) => {
    uploads.push(req)
    if (uploads.length === failUploadAt) throw uploadFailure
  }
  const remove = async (req: { id: number, filename: string }) => {
    deletes.push(req)
    if (deleteFailure) throw deleteFailure
  }
  return {
    uploads,
    deletes,
    intervention: interventionPhotos(7, { listInterventionFiles: list, uploadInterventionFile: upload, deleteInterventionFile: remove }),
    task: taskPhotos(7, { listTaskFiles: list, uploadTaskFile: upload, deleteTaskFile: remove }),
  }
}

const owners = ['intervention', 'task'] as const
const a = new Blob(['a'])
const b = new Blob(['b'])
const c = new Blob(['c'])

describe.each(owners)('uploadPhotos, for a %s', which => {
  it('uploads each photo in turn, and resolves to no refusal', async () => {
    const fake = fakeOwners()

    expect(await uploadPhotos([a, b], fake[which])).toEqual([])
    expect(fake.uploads).toEqual([{ id: 7, file: a }, { id: 7, file: b }])
  })

  it('keeps going past a refusal: the others of the same choice are still added (#320)', async () => {
    const fake = fakeOwners(2, refused('file exceeds the 10 MB limit', 413))

    expect(await uploadPhotos([a, b, c], fake[which])).toEqual(['file exceeds the 10 MB limit'])
    expect(fake.uploads).toEqual([{ id: 7, file: a }, { id: 7, file: b }, { id: 7, file: c }])
  })

  it('resolves to one reason per refused photo, in the order picked, even when they are the same (#320)', async () => {
    // Each refusal is its own error, as the client makes one per request: a
    // Response's body reads once.
    const owner = {
      list: async () => [],
      upload: async () => { throw refused('only JPEG, PNG, WebP and GIF images are allowed', 415) },
      remove: async () => undefined,
    }

    expect(await uploadPhotos([a, b], owner)).toEqual([
      'only JPEG, PNG, WebP and GIF images are allowed',
      'only JPEG, PNG, WebP and GIF images are allowed',
    ])
  })

  it('resolves to "Could not add the photo" for a refusal without a reason (#320)', async () => {
    const fake = fakeOwners(1)

    expect(await uploadPhotos([a], fake[which])).toEqual(['Could not add the photo'])
  })

  it('reports the progress after each saved photo', async () => {
    const fake = fakeOwners()
    const progress: [number, number][] = []

    await uploadPhotos([a, b], fake[which], (saved, total) => { progress.push([saved, total]) })

    expect(progress).toEqual([[1, 2], [2, 2]])
  })
})

describe('photoThumbnailUrl', () => {
  it('asks the server for the small copy of a photo, the thumbnail a grid shows (#320)', () => {
    expect(photoThumbnailUrl('/api/interventions/7/files/abc.jpg')).toBe('/api/interventions/7/files/abc.jpg?size=small')
  })

  it('adds the size to an address that already carries a query', () => {
    expect(photoThumbnailUrl('/api/equipments/3/photo/abc.jpg?view=1')).toBe('/api/equipments/3/photo/abc.jpg?view=1&size=small')
  })
})

describe('addingText', () => {
  it('says "Adding..." while one photo uploads', () => {
    expect(addingText({ saved: 0, total: 1 })).toBe('Adding...')
  })

  it('counts the photo in flight among the several chosen', () => {
    expect(addingText({ saved: 0, total: 3 })).toBe('Adding 1 of 3...')
    expect(addingText({ saved: 1, total: 3 })).toBe('Adding 2 of 3...')
    expect(addingText({ saved: 3, total: 3 })).toBe('Adding 3 of 3...')
  })
})

describe.each(owners)('deletePhoto, for a %s', which => {
  it('deletes the photo by its stored name, and resolves to null', async () => {
    const fake = fakeOwners()

    expect(await deletePhoto('abc.jpg', fake[which])).toBeNull()
    expect(fake.deletes).toEqual([{ id: 7, filename: 'abc.jpg' }])
  })

  it('resolves to "Failed to delete photo", whatever the backend says', async () => {
    const fake = fakeOwners(undefined, undefined, refused('file not found', 404))

    expect(await deletePhoto('abc.jpg', fake[which])).toBe('Failed to delete photo')
  })
})

describe('the photos a section lists', () => {
  it("reads an intervention's through listInterventionFiles and a task's through listTaskFiles", async () => {
    const listed: string[] = []
    const intervention = interventionPhotos(3, {
      async listInterventionFiles(req) { listed.push(`intervention ${req.id}`); return [] },
      uploadInterventionFile: async () => undefined,
      deleteInterventionFile: async () => undefined,
    })
    const task = taskPhotos(4, {
      async listTaskFiles(req) { listed.push(`task ${req.id}`); return [] },
      uploadTaskFile: async () => undefined,
      deleteTaskFile: async () => undefined,
    })

    await intervention.list()
    await task.list()

    expect(listed).toEqual(['intervention 3', 'task 4'])
  })
})
