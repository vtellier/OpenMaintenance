import { describe, expect, it } from 'vitest'
import { isSpaceSettingsPage, landingOf, landingSpace, legacySpacePage, parseSpaceAddress, spacePage, spacePath } from '@/lib/spaceAddress'

// A space's pages live under /s/<slug>/ (doc/gui/navigation.md, "URL structure").

describe('spacePath', () => {
  it('is the space\'s Dashboard with no page', () => {
    expect(spacePath('our-boat')).toBe('/s/our-boat/')
  })
  it('puts a page under the space', () => {
    expect(spacePath('our-boat', '/equipments')).toBe('/s/our-boat/equipments')
    expect(spacePath('house', '/equipments/12/edit/hours')).toBe('/s/house/equipments/12/edit/hours')
  })
})

describe('parseSpaceAddress', () => {
  it.each<[string, { slug: string, rest: string } | null]>([
    ['/s/our-boat/', { slug: 'our-boat', rest: '/' }],
    ['/s/our-boat', { slug: 'our-boat', rest: '/' }],
    ['/s/our-boat/equipments', { slug: 'our-boat', rest: '/equipments' }],
    ['/s/our-boat/equipments/12/history', { slug: 'our-boat', rest: '/equipments/12/history' }],
    ['/s/', null],
    ['/s//equipments', null],
    ['/settings', null],
    ['/', null],
    ['/equipments', null],
    ['/sx/boat/', null],
  ])('%s', (pathname, want) => {
    expect(parseSpaceAddress(pathname)).toEqual(want)
  })
})

describe('spacePage', () => {
  it.each([
    ['/', { page: 'dashboard' }],
    ['/equipments', { page: 'equipments' }],
    ['/history', { page: 'history' }],
    ['/history/12', { page: 'past-work', id: 12 }],
    ['/set-aside', { page: 'set-aside' }],
    ['/log', { page: 'log' }],
    ['/search', { page: 'search' }],
    ['/equipments/12', { page: 'equipment', id: 12, view: 'detail', tab: '' }],
    ['/equipments/12/history', { page: 'equipment', id: 12, view: 'detail', tab: 'history' }],
    ['/equipments/12/documents', { page: 'equipment', id: 12, view: 'detail', tab: 'documents' }],
    ['/equipments/12/info', { page: 'equipment', id: 12, view: 'detail', tab: 'info' }],
    ['/equipments/12/edit', { page: 'equipment', id: 12, view: 'edit' }],
    ['/equipments/12/edit/hours', { page: 'equipment', id: 12, view: 'hours' }],
    ['/equipments/12/edit/hours/correct', { page: 'equipment', id: 12, view: 'correct-hours' }],
    ['/equipments/12/delete', { page: 'equipment', id: 12, view: 'delete' }],
    ['/equipments/12/report', { page: 'equipment', id: 12, view: 'report' }],
    ['/tasks/12', { page: 'task', id: 12 }],
    ['/space', { page: 'space' }],
    ['/space/delete', { page: 'space-delete' }],
  ])('%s', (rest, want) => {
    expect(spacePage(rest)).toEqual(want)
  })

  it.each(['/settings', '/equipments/', '/equipments/abc', '/equipments/12/nope', '/tasks', '/tasks/', '/tasks/abc', '/tasks/12/nope', '/history/', '/history/abc', '/history/12/nope', '/set-aside/', '/set-aside/x', '/search/', '/space/', '/space/nope', '/nope', ''])('%s is no page of a space', rest => {
    expect(spacePage(rest)).toBeNull()
  })
})

describe('legacySpacePage', () => {
  // The space page is new in v2.1.0: no old address names it.
  it('is null for the space page and its delete page', () => {
    expect(legacySpacePage('/space')).toBeNull()
    expect(legacySpacePage('/space/delete')).toBeNull()
  })

  // The task page is new in v3.0.0: no old address names it.
  it('is null for a task page', () => {
    expect(legacySpacePage('/tasks/12')).toBeNull()
  })

  // The Can't do yet page is new too: no old address names it.
  it('is null for the Can\'t do yet page', () => {
    expect(legacySpacePage('/set-aside')).toBeNull()
  })

  // The Log work page is new too: no old address names it.
  it('is null for the Log work page', () => {
    expect(legacySpacePage('/log')).toBeNull()
  })

  // The past-work page is new too: no old address names it.
  it('is null for a past-work page', () => {
    expect(legacySpacePage('/history/12')).toBeNull()
  })

  // The Search page is new too: no old address names it.
  it('is null for the Search page', () => {
    expect(legacySpacePage('/search')).toBeNull()
  })

  // Addresses from before v2.1.0 (doc/gui/navigation.md).
  it('is the page an old address names', () => {
    expect(legacySpacePage('/equipments')).toEqual({ page: 'equipments' })
    expect(legacySpacePage('/history')).toEqual({ page: 'history' })
    expect(legacySpacePage('/equipments/12/edit')).toEqual({ page: 'equipment', id: 12, view: 'edit' })
  })
  it('is none for the root, which opens a space, and for any other path', () => {
    expect(legacySpacePage('/')).toBeNull()
    expect(legacySpacePage('/settings')).toBeNull()
    expect(legacySpacePage('/equipments/abc')).toBeNull()
  })
})

describe('landingSpace', () => {
  const spaces = [{ slug: 'boat' }, { slug: 'house' }]
  it('is the last space used on this device, while the account is still in it', () => {
    expect(landingSpace(spaces, 'house')).toBe('house')
  })
  it('is the first space listed when none was used', () => {
    expect(landingSpace(spaces, null)).toBe('boat')
  })
  it('is the first space listed when the one used is no longer the account\'s', () => {
    expect(landingSpace(spaces, 'gone')).toBe('boat')
  })
  it('is null for an account in no space', () => {
    expect(landingSpace([], 'boat')).toBeNull()
  })
})

describe('landingOf', () => {
  it('is unreadable when the list could not be read and no space is remembered', () => {
    expect(landingOf(null, null)).toEqual({ kind: 'unreadable' })
  })
  it('is none for an account in no space', () => {
    expect(landingOf([], null)).toEqual({ kind: 'none' })
    expect(landingOf([], 'boat')).toEqual({ kind: 'none' })
  })
  it('trusts the remembered space when the list could not be read', () => {
    expect(landingOf(null, 'boat')).toEqual({ kind: 'space', slug: 'boat' })
  })
  it('is the space landingSpace chooses when the list was read', () => {
    expect(landingOf([{ slug: 'boat' }, { slug: 'house' }], 'house')).toEqual({ kind: 'space', slug: 'house' })
    expect(landingOf([{ slug: 'boat' }, { slug: 'house' }], 'gone')).toEqual({ kind: 'space', slug: 'boat' })
  })
})

describe('isSpaceSettingsPage', () => {
  it('is true for the space page and its delete page', () => {
    expect(isSpaceSettingsPage('/space')).toBe(true)
    expect(isSpaceSettingsPage('/space/delete')).toBe(true)
  })
  it('is false for any other page, and for a path that only starts like one', () => {
    expect(isSpaceSettingsPage('/')).toBe(false)
    expect(isSpaceSettingsPage('/equipments')).toBe(false)
    expect(isSpaceSettingsPage('/space/other')).toBe(false)
    expect(isSpaceSettingsPage('/spaces')).toBe(false)
  })
})
