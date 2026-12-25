import { describe, expect, it } from 'vitest'
import { backHref, bottomTabEntries, isActiveSection, logWorkPageOpen, topBarEntries } from '@/lib/navigation'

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

  it('links the space sections to the current space, Settings to no space, and Log work to the Log work page', () => {
    expect(hrefs('our-boat', '/s/our-boat/')).toEqual(['/s/our-boat/', '/s/our-boat/equipments', '/s/our-boat/history', '/settings', '/s/our-boat/log'])
  })

  it('marks the Log work entry, which the bar styles as the action it is, not a section link', () => {
    const entries = topBarEntries('our-boat', '/s/our-boat/')
    expect(entries.find(e => e.label === 'Log work')?.logWork).toBe(true)
    expect(entries.find(e => e.label === 'Home')?.logWork).toBeUndefined()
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

  it('highlights no section on a page under the space that is not one, nor on the Log work page, and never marks Log work active', () => {
    expect(active('our-boat', '/s/our-boat/no-such-page')).toEqual([])
    expect(active('our-boat', '/s/our-boat/log')).toEqual([])
    expect(topBarEntries('our-boat', '/s/our-boat/log').find(e => e.label === 'Log work')?.active).toBe(false)
  })

  it('sends the space sections and Log work to / when no space is current (doc/gui/spaces.md, "Create your first space")', () => {
    expect(hrefs(null, '/')).toEqual(['/', '/', '/', '/settings', '/'])
    expect(labels(null, '/')).toEqual(['Home', 'Equipment', 'History', 'Settings', 'Log work'])
  })
})

describe('bottomTabEntries', () => {
  const labels = (slug: string | null, currentPath: string) => bottomTabEntries(slug, currentPath).map(e => e.label)
  const hrefs = (slug: string | null, currentPath: string) => bottomTabEntries(slug, currentPath).map(e => e.href)
  const active = (slug: string | null, currentPath: string) => bottomTabEntries(slug, currentPath).filter(e => e.active).map(e => e.label)

  it('names the tabs in order: Home, Equipment, Log work in the middle, History, Search', () => {
    expect(labels('our-boat', '/s/our-boat/')).toEqual(['Home', 'Equipment', 'Log work', 'History', 'Search'])
  })

  it('gives each tab an icon, Log work the Log work page\'s address and Search the Search page\'s', () => {
    const tabs = bottomTabEntries('our-boat', '/s/our-boat/')
    expect(tabs.map(t => t.icon)).toEqual(['home', 'box', 'plus', 'clock', 'search'])
    expect(hrefs('our-boat', '/s/our-boat/')).toEqual(['/s/our-boat/', '/s/our-boat/equipments', '/s/our-boat/log', '/s/our-boat/history', '/s/our-boat/search'])
    expect(tabs.find(t => t.label === 'Log work')?.logWork).toBe(true)
  })

  it('leaves Settings out (the gear on Home reaches it)', () => {
    expect(labels('our-boat', '/s/our-boat/')).not.toContain('Settings')
  })

  it('highlights the section of a page under the space', () => {
    expect(active('our-boat', '/s/our-boat/')).toEqual(['Home'])
    expect(active('our-boat', '/s/our-boat/equipments')).toEqual(['Equipment'])
    expect(active('our-boat', '/s/our-boat/equipments/12')).toEqual(['Equipment'])
    expect(active('our-boat', '/s/our-boat/history')).toEqual(['History'])
    // The Can't do yet page highlights Home (navigation.md, "Navigation pattern").
    expect(active('our-boat', '/s/our-boat/set-aside')).toEqual(['Home'])
    expect(active('our-boat', '/s/our-boat/search')).toEqual(['Search'])
    expect(active('our-boat', '/settings')).toEqual([])
  })

  it('sends every tab to / when no space is current, Log work in the middle included (doc/gui/spaces.md)', () => {
    expect(hrefs(null, '/')).toEqual(['/', '/', '/', '/', '/'])
    expect(labels(null, '/')).toEqual(['Home', 'Equipment', 'Log work', 'History', 'Search'])
  })
})

describe('logWorkPageOpen: the tabs hide while the Log work page is open, on a phone', () => {
  it('is true on the current space\'s Log work page only', () => {
    expect(logWorkPageOpen('our-boat', '/s/our-boat/log')).toBe(true)
    expect(logWorkPageOpen('our-boat', '/s/our-boat/')).toBe(false)
    expect(logWorkPageOpen('our-boat', '/s/our-boat/equipments')).toBe(false)
    expect(logWorkPageOpen('our-boat', '/s/our-boat/log/extra')).toBe(false)
    expect(logWorkPageOpen('our-boat', '/s/other-boat/log')).toBe(false)
  })

  it('is false with no current space', () => {
    expect(logWorkPageOpen(null, '/s/our-boat/log')).toBe(false)
    expect(logWorkPageOpen(null, '/')).toBe(false)
  })
})

describe('backHref: Back on a page below a section (navigation.md)', () => {
  const ORIGIN = 'http://localhost:5173'
  const ABOVE = '/s/my-space/equipments/12'

  it('leads to the page the user came from, when it was in the app', () => {
    expect(backHref(ORIGIN + '/s/my-space/equipments/12', ORIGIN, ABOVE)).toBe('/s/my-space/equipments/12')
    expect(backHref(ORIGIN + '/s/my-space/?from=home', ORIGIN, ABOVE)).toBe('/s/my-space/?from=home')
  })

  it('leads to the page above when opened from outside the app', () => {
    expect(backHref('', ORIGIN, ABOVE)).toBe(ABOVE)
    expect(backHref('https://another-site.example/page', ORIGIN, ABOVE)).toBe(ABOVE)
    expect(backHref('not a url', ORIGIN, ABOVE)).toBe(ABOVE)
  })

  it('does not lead back to the sign-in page or off the app', () => {
    expect(backHref(ORIGIN + '/sign-in', ORIGIN, ABOVE)).toBe(ABOVE)
    expect(backHref(ORIGIN + '//another-site.example', ORIGIN, ABOVE)).toBe(ABOVE)
  })
})
