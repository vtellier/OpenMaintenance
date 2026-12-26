import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import { addingText, setMainPhotoFrom, deletePhoto, interventionPhotos, photoAltText, photoCountOnPicture, photoCountWords, photoThumbnailUrl, swipeStep, taskPhotos, uploadPhotos, viewerPositionText } from '@/lib/photos'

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
      upload: async () => { throw refused('only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed', 415) },
      remove: async () => undefined,
    }

    expect(await uploadPhotos([a, b], owner)).toEqual([
      'only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed',
      'only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed',
    ])
  })

  it('resolves to "Could not add the photo" for a refusal without a reason (#320)', async () => {
    const fake = fakeOwners(1)

    expect(await uploadPhotos([a], fake[which])).toEqual(['Could not add the photo'])
  })

  it('reports the progress after each finished photo (#320 review)', async () => {
    const fake = fakeOwners()
    const progress: [number, number][] = []

    await uploadPhotos([a, b], fake[which], (finished, total) => { progress.push([finished, total]) })

    expect(progress).toEqual([[1, 2], [2, 2]])
  })

  it('moves the progress past a refusal: it counts the photos finished, not the ones saved (#320 review)', async () => {
    // The first photo is refused: the progress still moves to the second.
    const fake = fakeOwners(1, refused('file exceeds the 10 MB limit', 413))
    const progress: [number, number][] = []

    await uploadPhotos([a, b], fake[which], (finished, total) => { progress.push([finished, total]) })

    expect(progress).toEqual([[1, 2], [2, 2]])
  })
})

describe('photoThumbnailUrl', () => {
  it('asks for the small copy on rows and the edit form thumbnail', () => {
    expect(photoThumbnailUrl('/api/interventions/7/files/abc.jpg', 'small')).toBe('/api/interventions/7/files/abc.jpg?size=small')
  })

  it('asks for the medium copy on cards, photo grids and the top of the equipment page (#356)', () => {
    expect(photoThumbnailUrl('/api/interventions/7/files/abc.jpg', 'medium')).toBe('/api/interventions/7/files/abc.jpg?size=medium')
  })

  it('adds the size to an address that already carries a query', () => {
    expect(photoThumbnailUrl('/api/equipments/3/photo/abc.jpg?view=1', 'small')).toBe('/api/equipments/3/photo/abc.jpg?view=1&size=small')
    expect(photoThumbnailUrl('/api/equipments/3/photo/abc.jpg?view=1', 'medium')).toBe('/api/equipments/3/photo/abc.jpg?view=1&size=medium')
  })
})

describe('addingText', () => {
  it('says "Adding..." while one photo uploads', () => {
    expect(addingText({ finished: 0, total: 1 })).toBe('Adding...')
  })

  it('counts the photo in flight among the several chosen', () => {
    expect(addingText({ finished: 0, total: 3 })).toBe('Adding 1 of 3...')
    expect(addingText({ finished: 1, total: 3 })).toBe('Adding 2 of 3...')
    expect(addingText({ finished: 3, total: 3 })).toBe('Adding 3 of 3...')
  })
})

describe('photoAltText', () => {
  it('says what the photo belongs to, not its file name (doc/gui/design.md, "Accessibility")', () => {
    expect(photoAltText(0, 'Engine oil & filter change')).toBe('Photo 1 of Engine oil & filter change')
    expect(photoAltText(1, 'Engine oil & filter change')).toBe('Photo 2 of Engine oil & filter change')
  })

  it('stops at the number when what it belongs to has no name yet', () => {
    expect(photoAltText(0, '')).toBe('Photo 1')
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

describe('viewerPositionText', () => {
  it('says where the viewed photo is among the grid\'s, "2 of 5" (#320)', () => {
    expect(viewerPositionText(0, 5)).toBe('1 of 5')
    expect(viewerPositionText(1, 5)).toBe('2 of 5')
    expect(viewerPositionText(4, 5)).toBe('5 of 5')
  })

  it('says nothing for a single photo: there is nowhere to go (#320)', () => {
    expect(viewerPositionText(0, 1)).toBeNull()
    expect(viewerPositionText(0, 0)).toBeNull()
  })
})

describe('swipeStep', () => {
  it('a horizontal drag left goes to the next photo, right to the previous one (#320)', () => {
    expect(swipeStep(-120, 10)).toBe(1)
    expect(swipeStep(120, -10)).toBe(-1)
  })

  it('a drag of 50 px or less stays on the same photo', () => {
    expect(swipeStep(-50, 0)).toBe(0)
    expect(swipeStep(50, 0)).toBe(0)
    expect(swipeStep(-30, 5)).toBe(0)
  })

  it('a mostly vertical drag stays on the same photo', () => {
    expect(swipeStep(-120, 200)).toBe(0)
    expect(swipeStep(10, -300)).toBe(0)
  })

  it('any drag stays while the photo is zoomed: it pans the photo instead (#320)', () => {
    expect(swipeStep(-120, 10, true)).toBe(0)
    expect(swipeStep(120, -10, true)).toBe(0)
  })
})

describe('setMainPhotoFrom', () => {
  const endpoint = '/api/equipments/7/photo'
  const photoUrl = '/api/interventions/3/files/abc.jpg'

  // A job's photo is copied (#365): the File answered is the copy, under a name
  // of its own, which the viewer follows.
  it('names the photo by its url in a JSON PUT, and answers the stored name of the main photo (#320)', async () => {
    const calls: { url: string, init?: RequestInit }[] = []
    const fetchFn = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return new Response(JSON.stringify({ name: 'copy.jpg' }), { status: 200 })
    }) as typeof fetch

    expect(await setMainPhotoFrom(endpoint, photoUrl, fetchFn)).toEqual({ kind: 'ok', name: 'copy.jpg' })
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe(endpoint)
    expect(calls[0].init?.method).toBe('PUT')
    expect(calls[0].init?.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ from: photoUrl })
  })

  it('answers the server\'s reason when it refuses the copy (#320)', async () => {
    const fetchFn = (async () => new Response(JSON.stringify({ error: 'Photo not found on this equipment' }), { status: 400 })) as typeof fetch

    expect(await setMainPhotoFrom(endpoint, photoUrl, fetchFn)).toEqual({ kind: 'error', message: 'Photo not found on this equipment' })
  })

  it('falls back to a generic message when the refusal gives no reason (#320)', async () => {
    const fetchFn = (async () => new Response('Bad Gateway', { status: 502 })) as typeof fetch

    expect(await setMainPhotoFrom(endpoint, photoUrl, fetchFn)).toEqual({ kind: 'error', message: 'Could not use the photo' })
  })

  it('falls back to the generic message when the server cannot be reached (#320)', async () => {
    const fetchFn = (async () => { throw new Error('network') }) as typeof fetch

    expect(await setMainPhotoFrom(endpoint, photoUrl, fetchFn)).toEqual({ kind: 'error', message: 'Could not use the photo' })
  })

  it('says the browser is signed out on a 401: a write keeps the page (#349)', async () => {
    const fetchFn = (async () => new Response('', { status: 401 })) as typeof fetch

    expect(await setMainPhotoFrom(endpoint, photoUrl, fetchFn))
      .toEqual({ kind: 'error', message: 'You are signed out. Sign in in another tab, then save again.' })
  })
})

describe('photoCountOnPicture', () => {
  it('shows the count from 2 photos up (doc/gui/photos.md, "Where they show")', () => {
    expect(photoCountOnPicture(2)).toBe(2)
    expect(photoCountOnPicture(12)).toBe(12)
  })

  it('shows nothing at 1 photo or none', () => {
    expect(photoCountOnPicture(1)).toBeNull()
    expect(photoCountOnPicture(0)).toBeNull()
    expect(photoCountOnPicture(undefined)).toBeNull()
    expect(photoCountOnPicture(null)).toBeNull()
  })
})

describe('photoCountWords', () => {
  it('says the count in words for screen readers, not a bare number', () => {
    expect(photoCountWords(2)).toBe('2 photos')
    expect(photoCountWords(12)).toBe('12 photos')
    expect(photoCountWords(1)).toBe('1 photo')
  })
})
