import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { doneOnText, pastWorkBackHref, pastWorkBackLabel, pastWorkFacts, pastWorkHref, pastWorkLoadError } from '@/lib/pastWork'

// The rules of the past-work page (doc/gui/history.md, "Past-work page";
// navigation.md, "Pages below a section"). Pages only render them.

const NOW = new Date('2026-06-15T12:00:00Z')
const ORIGIN = 'http://localhost:5173'

/** Hours as formatHours reads them, whatever the locale. */
const h = (n: number) => new Intl.NumberFormat('en-US').format(n) + '\u00a0h'

describe('doneOnText', () => {
  it('reads "Done on Apr 24", with the year when it is not the current one', () => {
    expect(doneOnText({ taskId: 12, date: '2026-04-24' }, NOW)).toBe('Done on Apr 24')
    expect(doneOnText({ taskId: 12, date: '2025-03-14' }, NOW)).toBe('Done on Mar 14, 2025')
  })

  it('adds "· one-off repair" on a one-off repair', () => {
    expect(doneOnText({ taskId: null, date: '2026-04-24' }, NOW)).toBe('Done on Apr 24 · one-off repair')
  })
})

describe('pastWorkFacts', () => {
  it('lists each fact that has a value, in the spec\'s order', () => {
    expect(pastWorkFacts({
      hoursAt: 2, hoursTotal: 1436, location: 'Yard', performedBy: 'Boatyard', expiryDate: '2027-01-04',
    }, 'Main engine', true, NOW)).toEqual([
      { label: 'Equipment', value: 'Main engine' },
      { label: 'Hour meter', value: `${h(2)} (total ${h(1436)})` },
      { label: 'Place', value: 'Yard' },
      { label: 'Done by', value: 'Boatyard' },
      { label: 'New expiry date', value: 'Jan 4, 2027' },
    ])
  })

  it('leaves out every fact that has no value', () => {
    expect(pastWorkFacts({}, null, false, NOW)).toEqual([])
    expect(pastWorkFacts({ hoursAt: null, location: '', performedBy: '' }, '', false, NOW)).toEqual([])
  })

  it('reads an hour-meter replacement as its two readings, with the total as in the list', () => {
    const facts = pastWorkFacts({ hoursAt: 1434, meterStart: 0, hoursTotal: 1436 }, 'Main engine', true, NOW)
    expect(facts).toEqual([
      { label: 'Equipment', value: 'Main engine' },
      { label: 'Hour meter', value: `${h(1434)} → ${h(0)} (total ${h(1436)})` },
    ])
  })

  it('reads the hour meter without the total on an equipment with no replacement', () => {
    const facts = pastWorkFacts({ hoursAt: 512, hoursTotal: 512 }, 'Main engine', false, NOW)
    expect(facts).toEqual([
      { label: 'Equipment', value: 'Main engine' },
      { label: 'Hour meter', value: h(512) },
    ])
  })
})

describe('pastWorkHref', () => {
  it('is the intervention\'s address under the space\'s History', () => {
    expect(pastWorkHref('my-space', 12)).toBe('/s/my-space/history/12')
  })
})

describe('pastWorkBackHref', () => {
  it('leads to the page the past work was opened from, when it was in the app', () => {
    expect(pastWorkBackHref('my-space', ORIGIN + '/s/my-space/history?equipment=4', ORIGIN)).toBe('/s/my-space/history?equipment=4')
    expect(pastWorkBackHref('my-space', ORIGIN + '/s/my-space/tasks/12', ORIGIN)).toBe('/s/my-space/tasks/12')
  })

  it('leads to History otherwise', () => {
    expect(pastWorkBackHref('my-space', '', ORIGIN)).toBe('/s/my-space/history')
    expect(pastWorkBackHref('my-space', 'https://another-site.example/page', ORIGIN)).toBe('/s/my-space/history')
    expect(pastWorkBackHref('my-space', 'not a url', ORIGIN)).toBe('/s/my-space/history')
    expect(pastWorkBackHref('my-space', ORIGIN + '/sign-in', ORIGIN)).toBe('/s/my-space/history')
    expect(pastWorkBackHref('my-space', ORIGIN + '//another-site.example', ORIGIN)).toBe('/s/my-space/history')
  })
})

describe('pastWorkBackLabel', () => {
  const equipmentHref = '/s/my-space/equipments/4'

  it('names the task when Back leads to the job\'s task page', () => {
    expect(pastWorkBackLabel('/s/my-space/tasks/12', '/s/my-space/tasks/12', 'Engine oil & filter change', equipmentHref, 'Main engine'))
      .toBe('Engine oil & filter change')
    // With the task page's own query, still the task's name.
    expect(pastWorkBackLabel('/s/my-space/tasks/12?from=home', '/s/my-space/tasks/12', 'Engine oil & filter change', equipmentHref, 'Main engine'))
      .toBe('Engine oil & filter change')
  })

  it('names the equipment when Back leads to its page', () => {
    expect(pastWorkBackLabel(equipmentHref, '/s/my-space/tasks/12', 'Engine oil & filter change', equipmentHref, 'Main engine'))
      .toBe('Main engine')
  })

  it('names the section otherwise, as taskBackLabel does', () => {
    expect(pastWorkBackLabel('/s/my-space/history?equipment=4', '/s/my-space/tasks/12', 'Engine oil & filter change', equipmentHref, 'Main engine'))
      .toBe('History')
    expect(pastWorkBackLabel('/s/my-space/', '/s/my-space/tasks/12', 'Engine oil & filter change', equipmentHref, 'Main engine'))
      .toBe('Home')
    // The Search page the job was opened from.
    expect(pastWorkBackLabel('/s/my-space/search?q=oil', '/s/my-space/tasks/12', 'Engine oil & filter change', equipmentHref, 'Main engine'))
      .toBe('Search')
    // Another task's page, or no task of the job: the section's name.
    expect(pastWorkBackLabel('/s/my-space/tasks/99', '/s/my-space/tasks/12', 'Engine oil & filter change', equipmentHref, 'Main engine'))
      .toBe('Task')
    expect(pastWorkBackLabel('/s/my-space/tasks/12', null, null, equipmentHref, 'Main engine'))
      .toBe('Task')
  })
})

describe('the past-work texts resolve when called, so a language change changes them', () => {
  const FR = {
    'Done on {date}': 'Fait le {date}',
    'Done on {date} · one-off repair': 'Fait le {date} · réparation ponctuelle',
    'Equipment': 'Équipement',
    'Hour meter': 'Compteur horaire',
    'Place': 'Lieu',
    'Done by': 'Fait par',
    'New expiry date': 'Nouvelle date d’expiration',
    'Could not load the job. Try again.': 'Impossible de charger le job. Réessayez.',
  }

  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: FR })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('resolves the Done on line with its value inside', () => {
    expect(doneOnText({ taskId: 12, date: '2026-04-24' }, NOW)).toBe('Fait le 24 avr.')
    expect(doneOnText({ taskId: null, date: '2026-04-24' }, NOW)).toBe('Fait le 24 avr. · réparation ponctuelle')
  })

  it('resolves the fact labels in the language in use', () => {
    const facts = pastWorkFacts(
      { hoursAt: 2, location: 'Yard', performedBy: 'Boatyard', expiryDate: '2027-01-04' }, 'Main engine', false, NOW,
    )
    expect(facts.map(fact => fact.label)).toEqual(['Équipement', 'Compteur horaire', 'Lieu', 'Fait par', 'Nouvelle date d’expiration'])
  })

  it('resolves the load error in the language in use', () => {
    expect(pastWorkLoadError()).toBe('Impossible de charger le job. Réessayez.')
  })
})
