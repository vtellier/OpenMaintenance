import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import { deletePhoto, interventionPhotos, taskPhotos, uploadPhotos } from '@/lib/photos'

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

describe.each(owners)('uploadPhotos, for a %s', which => {
  it('uploads each photo in turn, and resolves to null', async () => {
    const fake = fakeOwners()

    expect(await uploadPhotos([a, b], fake[which])).toBeNull()
    expect(fake.uploads).toEqual([{ id: 7, file: a }, { id: 7, file: b }])
  })

  it('stops at the first refusal, with the reason the backend gives (#129)', async () => {
    const fake = fakeOwners(1, refused('file exceeds the 10 MB limit', 413))

    expect(await uploadPhotos([a, b], fake[which])).toBe('file exceeds the 10 MB limit')
    expect(fake.uploads).toEqual([{ id: 7, file: a }])
  })

  it('resolves to a fallback without a reason', async () => {
    const fake = fakeOwners(2)

    expect(await uploadPhotos([a, b], fake[which])).toBe('Failed to upload photo')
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
