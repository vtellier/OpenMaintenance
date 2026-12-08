import { describe, expect, it } from 'vitest'
import { isActiveSection, navSections } from '@/lib/navigation'

describe('isActiveSection', () => {
  it.each<[string, string, boolean]>([
    ['/', '/', true],
    ['/', '/equipments', false],
    ['/', '/no-such-page', false],
    ['/equipments', '/equipments', true],
    // An equipment page, its tabs and its forms highlight Equipments.
    ['/equipments', '/equipments/12', true],
    ['/equipments', '/equipments/12/history', true],
    ['/equipments', '/equipments/12/edit/hours/correct', true],
    ['/equipments', '/', false],
    ['/history', '/history', true],
    ['/history', '/equipments/12/history', false],
    ['/settings', '/settings', true],
    ['/settings', '/equipments', false],
    // Not Found highlights no section...
    ['/settings', '/no-such-page', false],
    // ...unless its path starts like one.
    ['/settings', '/settingsx', true],
  ])('section %j on %j: %j', (sectionPath, currentPath, expected) => {
    expect(isActiveSection(sectionPath, currentPath)).toBe(expected)
  })
})

describe('navSections', () => {
  const hrefs = (slug: string | null, currentPath: string) => navSections(slug, currentPath).map(s => s.href)
  const active = (slug: string | null, currentPath: string) => navSections(slug, currentPath).filter(s => s.active).map(s => s.label)

  it('links the three space sections to the current space, and Settings to no space', () => {
    expect(hrefs('our-boat', '/s/our-boat/')).toEqual(['/s/our-boat/', '/s/our-boat/equipments', '/s/our-boat/history', '/settings'])
  })
  it('names the four sections in order', () => {
    expect(navSections('b', '/').map(s => s.label)).toEqual(['Dashboard', 'Equipments', 'History', 'Settings'])
  })
  it('highlights the section of a page under the space', () => {
    expect(active('our-boat', '/s/our-boat/')).toEqual(['Dashboard'])
    expect(active('our-boat', '/s/our-boat/equipments')).toEqual(['Equipments'])
    expect(active('our-boat', '/s/our-boat/equipments/12/edit')).toEqual(['Equipments'])
    expect(active('our-boat', '/s/our-boat/history')).toEqual(['History'])
  })
  it('highlights Settings on a page of no space', () => {
    expect(active('our-boat', '/settings')).toEqual(['Settings'])
    expect(active('our-boat', '/settings/password')).toEqual(['Settings'])
  })
  it('highlights Settings on the space page and its delete page', () => {
    expect(active('our-boat', '/s/our-boat/space')).toEqual(['Settings'])
    expect(active('our-boat', '/s/our-boat/space/delete')).toEqual(['Settings'])
  })
  it('highlights nothing on a page under the space that is not a section', () => {
    expect(active('our-boat', '/s/our-boat/settings')).toEqual([])
    expect(active('our-boat', '/s/our-boat/no-such-page')).toEqual([])
  })
  it('sends the space sections to / when no space is current: / says what to do', () => {
    expect(hrefs(null, '/')).toEqual(['/', '/', '/', '/settings'])
  })
})
