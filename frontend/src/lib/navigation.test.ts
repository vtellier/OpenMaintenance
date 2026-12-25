import { describe, expect, it } from 'vitest'
import { bottomTabEntries, isActiveSection, topBarEntries } from '@/lib/navigation'

describe('isActiveSection', () => {
  it.each<[string, string, boolean]>([
    ['/', '/', true],
    ['/', '/equipments', false],
    ['/', '/no-such-page', false],
    ['/equipments', '/equipments', true],
    // An equipment page, its tabs and its forms highlight Equipment.
    ['/equipments', '/equipments/12', true],
    ['/equipments', '/equipments/12/history', true],
    ['/equipments', '/equipments/12/edit/hours/correct', true],
    ['/equipments', '/equipments/12/report', true],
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

describe('topBarEntries', () => {
  const labels = (slug: string | null, currentPath: string) => topBarEntries(slug, currentPath).map(e => e.label)
  const hrefs = (slug: string | null, currentPath: string) => topBarEntries(slug, currentPath).map(e => e.href)
  const active = (slug: string | null, currentPath: string) => topBarEntries(slug, currentPath).filter(e => e.active).map(e => e.label)

  it('names the entries in order: Home, Equipment, History, Settings, then the Log work button', () => {
    expect(labels('our-boat', '/s/our-boat/')).toEqual(['Home', 'Equipment', 'History', 'Settings', 'Log work'])
  })

  it('links the space sections to the current space, Settings to no space, and Log work to no address: it opens the present form', () => {
    expect(hrefs('our-boat', '/s/our-boat/')).toEqual(['/s/our-boat/', '/s/our-boat/equipments', '/s/our-boat/history', '/settings', null])
  })

  it('leaves Search out until its screen exists', () => {
    expect(labels('our-boat', '/s/our-boat/')).not.toContain('Search')
  })

  it('highlights the section of a page under the space', () => {
    expect(active('our-boat', '/s/our-boat/')).toEqual(['Home'])
    expect(active('our-boat', '/s/our-boat/equipments')).toEqual(['Equipment'])
    expect(active('our-boat', '/s/our-boat/equipments/12')).toEqual(['Equipment'])
    expect(active('our-boat', '/s/our-boat/equipments/12/edit')).toEqual(['Equipment'])
    expect(active('our-boat', '/s/our-boat/equipments/12/report')).toEqual(['Equipment'])
    // A task page highlights Equipment, the section its equipment belongs to.
    expect(active('our-boat', '/s/our-boat/tasks/12')).toEqual(['Equipment'])
    expect(active('our-boat', '/s/our-boat/history')).toEqual(['History'])
    // The Can't do yet page highlights Home (navigation.md, "Navigation pattern").
    expect(active('our-boat', '/s/our-boat/set-aside')).toEqual(['Home'])
  })

  it('highlights Settings on a page of no space and on the space page and its delete page', () => {
    expect(active('our-boat', '/settings')).toEqual(['Settings'])
    expect(active('our-boat', '/settings/password')).toEqual(['Settings'])
    expect(active('our-boat', '/s/our-boat/space')).toEqual(['Settings'])
    expect(active('our-boat', '/s/our-boat/space/delete')).toEqual(['Settings'])
  })

  it('highlights no section on a page under the space that is not one, and never marks Log work active', () => {
    expect(active('our-boat', '/s/our-boat/no-such-page')).toEqual([])
    expect(topBarEntries('our-boat', '/s/our-boat/').find(e => e.label === 'Log work')?.active).toBe(false)
  })

  it('sends the space sections to / when no space is current, and leaves Log work out: there is nothing to log work on', () => {
    expect(hrefs(null, '/')).toEqual(['/', '/', '/', '/settings'])
    expect(labels(null, '/')).toEqual(['Home', 'Equipment', 'History', 'Settings'])
  })
})

describe('bottomTabEntries', () => {
  const labels = (slug: string | null, currentPath: string) => bottomTabEntries(slug, currentPath).map(e => e.label)
  const hrefs = (slug: string | null, currentPath: string) => bottomTabEntries(slug, currentPath).map(e => e.href)
  const active = (slug: string | null, currentPath: string) => bottomTabEntries(slug, currentPath).filter(e => e.active).map(e => e.label)

  it('names the tabs in order: Home, Equipment, Log work in the middle, History', () => {
    expect(labels('our-boat', '/s/our-boat/')).toEqual(['Home', 'Equipment', 'Log work', 'History'])
  })

  it('gives each tab an icon, and Log work no address: it opens the present form', () => {
    const tabs = bottomTabEntries('our-boat', '/s/our-boat/')
    expect(tabs.map(t => t.icon)).toEqual(['home', 'box', 'plus', 'clock'])
    expect(hrefs('our-boat', '/s/our-boat/')).toEqual(['/s/our-boat/', '/s/our-boat/equipments', null, '/s/our-boat/history'])
  })

  it('leaves Settings out (the gear on Home reaches it) and Search out (no screen yet)', () => {
    expect(labels('our-boat', '/s/our-boat/')).not.toContain('Settings')
    expect(labels('our-boat', '/s/our-boat/')).not.toContain('Search')
  })

  it('highlights the section of a page under the space', () => {
    expect(active('our-boat', '/s/our-boat/')).toEqual(['Home'])
    expect(active('our-boat', '/s/our-boat/equipments')).toEqual(['Equipment'])
    expect(active('our-boat', '/s/our-boat/equipments/12')).toEqual(['Equipment'])
    expect(active('our-boat', '/s/our-boat/history')).toEqual(['History'])
    // The Can't do yet page highlights Home (navigation.md, "Navigation pattern").
    expect(active('our-boat', '/s/our-boat/set-aside')).toEqual(['Home'])
    expect(active('our-boat', '/settings')).toEqual([])
  })

  it('sends the space tabs to / when no space is current, and leaves Log work out', () => {
    expect(hrefs(null, '/')).toEqual(['/', '/', '/'])
  })
})
