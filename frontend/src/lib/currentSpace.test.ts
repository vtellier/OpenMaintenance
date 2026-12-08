import { describe, expect, it } from 'vitest'
import { currentSpace, firstSpaceSlug, inSpace, namesCurrentSpace, noSpaceAnswer } from '@/lib/currentSpace'

// Until #234, the web UI works on the first space GET /api/spaces lists
// (doc/spaces.md, "The web UI until #234").

describe('currentSpace', () => {
  it('can never be a real slug', () => {
    // A slug does not start or end with a hyphen.
    expect(currentSpace).toBe('-')
  })
})

describe('namesCurrentSpace', () => {
  it.each<[string, boolean]>([
    ['/api/spaces/-/equipments', true],
    ['/api/spaces/-/groups', true],
    ['/api/spaces/-/tasks', true],
    ['/api/spaces/-/interventions', true],
    ['/api/spaces/-/equipments?x=1', true],
    ['/api/spaces/our-boat/equipments', false],
    ['/api/spaces', false],
    ['/api/spaces/-/members', false],
    ['/api/equipments/12', false],
  ])('%s -> %s', (url, want) => {
    expect(namesCurrentSpace(url)).toBe(want)
  })
})

describe('firstSpaceSlug', () => {
  it('is the first space listed', () => {
    expect(firstSpaceSlug([{ slug: 'boat' }, { slug: 'house' }])).toBe('boat')
  })
  it('is null for an account in no space', () => {
    expect(firstSpaceSlug([])).toBeNull()
  })
})

describe('inSpace', () => {
  it('puts the space of the list in the address', () => {
    expect(inSpace('/api/spaces/-/tasks', 'our-boat')).toBe('/api/spaces/our-boat/tasks')
    expect(inSpace('/api/spaces/-/equipments?a=b', 'x1')).toBe('/api/spaces/x1/equipments?a=b')
  })
})

describe('noSpaceAnswer', () => {
  it('is an empty list for a GET: an account in no space sees empty pages', () => {
    expect(noSpaceAnswer('GET')).toBe('[]')
  })
  it('is none for a create: the backend refuses it', () => {
    expect(noSpaceAnswer('POST')).toBeNull()
  })
})
