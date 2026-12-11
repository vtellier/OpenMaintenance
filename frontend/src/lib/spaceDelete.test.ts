import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import { spaceGone } from '@/lib/spaces'
import { canDeleteSpace, deleteCountsOf, deleteSpace, deleteSummary } from '@/lib/spaceDelete'

// The space's delete page (doc/gui/spaces.md, "Delete page").

const answer = (status: number, body: unknown = { error: 'reason' }) =>
  new ResponseError(new Response(JSON.stringify(body), { status }))

describe('deleteCountsOf', () => {
  it('counts the equipments, tasks and interventions, and sums the photos of the tasks and of the interventions', () => {
    expect(deleteCountsOf([{}, {}], [{ photoCount: 1 }, { photoCount: 3 }, {}], [{ photoCount: 2 }, { photoCount: 0 }, {}, { photoCount: 5 }]))
      .toEqual({ equipments: 2, tasks: 3, interventions: 4, photos: 11 })
  })
  it('counts the photos of the tasks alone', () => {
    expect(deleteCountsOf([{}], [{ photoCount: 2 }, { photoCount: 4 }], []))
      .toEqual({ equipments: 1, tasks: 2, interventions: 0, photos: 6 })
  })
  it('counts a task with no photoCount as having none', () => {
    expect(deleteCountsOf([{}], [{}, { photoCount: 1 }], [{}]))
      .toEqual({ equipments: 1, tasks: 2, interventions: 1, photos: 1 })
  })
  it('is all zero for an empty space', () => {
    expect(deleteCountsOf([], [], [])).toEqual({ equipments: 0, tasks: 0, interventions: 0, photos: 0 })
  })
})

describe('deleteSummary', () => {
  it('says what is deleted, with the documents and the members', () => {
    expect(deleteSummary({ equipments: 12, tasks: 48, interventions: 230, photos: 85 }, 3))
      .toBe("This deletes 12 equipments, 48 tasks, 230 interventions and 85 photos, with the equipments' documents. Its 3 members lose access; their accounts stay. This cannot be undone.")
  })
  it('leaves a count of zero out, and uses the singular', () => {
    expect(deleteSummary({ equipments: 1, tasks: 1, interventions: 0, photos: 0 }, 2))
      .toBe("This deletes 1 equipment and 1 task, with the equipments' documents. Its 2 members lose access; their accounts stay. This cannot be undone.")
    expect(deleteSummary({ equipments: 3, tasks: 0, interventions: 0, photos: 0 }, 2))
      .toBe("This deletes 3 equipments, with the equipments' documents. Its 2 members lose access; their accounts stay. This cannot be undone.")
  })
  it('says the space is empty when it has no equipment', () => {
    expect(deleteSummary({ equipments: 0, tasks: 0, interventions: 0, photos: 0 }, 1))
      .toBe('The space is empty. Its 1 member loses access; their account stays. This cannot be undone.')
  })
})

describe('canDeleteSpace', () => {
  it('needs the space\'s name, ignoring spaces at either end', () => {
    expect(canDeleteSpace('Our boat', 'Our boat')).toBe(true)
    expect(canDeleteSpace('Our boat', '  Our boat ')).toBe(true)
  })
  it('refuses anything else, case included', () => {
    expect(canDeleteSpace('Our boat', '')).toBe(false)
    expect(canDeleteSpace('Our boat', 'our boat')).toBe(false)
    expect(canDeleteSpace('Our boat', 'Our')).toBe(false)
  })
})

describe('deleteSpace', () => {
  it('deletes the space and resolves to null', async () => {
    const calls: unknown[] = []
    expect(await deleteSpace('our-boat', { async deleteSpace(req) { calls.push(req) } })).toBeNull()
    expect(calls).toEqual([{ slug: 'our-boat' }])
  })
  it('says an owner is needed, on a 403, rather than the server\'s text', async () => {
    expect(await deleteSpace('b', { async deleteSpace(): Promise<never> { throw answer(403, { error: 'owners only' }) } })).toBe('Only an owner can do this.')
  })
  it('says the space is gone on a 404, not that it was deleted: the address may have moved', async () => {
    expect(await deleteSpace('b', { async deleteSpace(): Promise<never> { throw answer(404, { error: 'Space not found' }) } })).toBe(spaceGone)
  })
  it('resolves to the reason for any other failure', async () => {
    expect(await deleteSpace('b', { async deleteSpace(): Promise<never> { throw answer(500, { error: 'boom' }) } })).toBe('boom')
  })
})
