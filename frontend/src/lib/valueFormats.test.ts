import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { messages as es } from '@/locales/es/messages'
import { loadAgents } from '@/lib/agentTokens'
import type { AgentsApis } from '@/lib/agentTokens'
import { comingUpTimeline } from '@/lib/comingUp'
import { emptySpaceAdd } from '@/lib/emptySpace'
import { taskRowsInOrder } from '@/lib/equipmentDetail'
import { lastReadingHint } from '@/lib/equipmentForm'
import { equipmentList } from '@/lib/equipmentGroups'
import { formatFileSize, formatHours, interventionReadingsText } from '@/lib/format'
import { homeEquipmentCards } from '@/lib/homeEquipment'
import { hourBarOf, hourMeterRows, nextHourTask } from '@/lib/hourMeterRows'
import { defaultReportPrefs, sortedOrder } from '@/lib/report'
import { spaceRowsOf, switcherEntries } from '@/lib/spaces'
import { byUrgency } from '@/lib/urgency'

const CATALOGS = { en, fr, es }

function use(locale: string) {
  i18n.loadAndActivate({ locale, messages: CATALOGS[locale.split('-')[0] as keyof typeof CATALOGS] })
}

afterEach(() => use('en-US'))

const SIZES = [500, 1536, 10 * 1024, 99 * 1024, 5.5 * 1024 * 1024, 25 * 1024 * 1024, 1234.4 * 1024 * 1024]

describe('a file size in the language and region in use', () => {
  it.each([
    ['en-US', ['500 B', '1.5 KB', '10 KB', '99 KB', '5.5 MB', '25 MB', '1.2 GB']],
    ['en-GB', ['500 B', '1.5 KB', '10 KB', '99 KB', '5.5 MB', '25 MB', '1.2 GB']],
    ['fr-FR', ['500 o', '1,5 Ko', '10 Ko', '99 Ko', '5,5 Mo', '25 Mo', '1,2 Go']],
    ['fr-CA', ['500 o', '1,5 Ko', '10 Ko', '99 Ko', '5,5 Mo', '25 Mo', '1,2 Go']],
    ['fr-US', ['500 o', '1.5 Ko', '10 Ko', '99 Ko', '5.5 Mo', '25 Mo', '1.2 Go']],
    ['es-ES', ['500 B', '1,5 KB', '10 KB', '99 KB', '5,5 MB', '25 MB', '1,2 GB']],
    ['es-MX', ['500 B', '1.5 KB', '10 KB', '99 KB', '5.5 MB', '25 MB', '1.2 GB']],
  ])('%s', (locale, expected) => {
    use(locale)
    expect(SIZES.map(size => formatFileSize(size))).toEqual(expected.map(text => text.replace(' ', '\u00a0')))
  })

  it('separates thousands', () => {
    expect(formatFileSize(1023)).toBe('1,023\u00a0B')
    use('fr-FR')
    expect(formatFileSize(1023)).toBe('1\u202f023\u00a0o')
  })
})

describe('hours in the language and region in use', () => {
  it.each([
    ['en-US', '12,500\u00a0h'],
    ['en-GB', '12,500\u00a0h'],
    ['en-FR', '12\u202f500\u00a0h'],
    ['fr-FR', '12\u202f500\u00a0h'],
    ['fr-CA', '12\u00a0500\u00a0h'],
    ['fr-US', '12,500\u00a0h'],
    ['es-ES', '12.500\u00a0h'],
    ['es-MX', '12,500\u00a0h'],
  ])('%s', (locale, expected) => {
    use(locale)
    expect(formatHours(12500)).toBe(expected)
  })

  it('writes both readings of a replacement and the total', () => {
    use('fr-FR')
    expect(interventionReadingsText({ hoursAt: 12500, meterStart: 0, hoursTotal: 12500 }, true))
      .toBe('12\u202f500\u00a0h → 0\u00a0h (total 12\u202f500\u00a0h)')
  })
})

describe('the numbers a rule writes in a sentence', () => {
  it('groups the hours used of an interval as the region does', () => {
    use('fr-FR')
    expect(hourBarOf({ hoursInterval: 20000, dueInHours: 7500 }, false)?.usedText).toContain('12\u202f500')
    use('es-ES')
    expect(hourBarOf({ hoursInterval: 20000, dueInHours: 7500 }, false)?.usedText).toContain('12.500')
    use('en-US')
    expect(hourBarOf({ hoursInterval: 20000, dueInHours: 7500 }, false)?.usedText).toBe('12,500 of 20,000\u00a0h used')
  })

  it('writes the last reading as every other hour reading', () => {
    expect(lastReadingHint({ minHours: 12500 })).toBe('Last reading: 12,500\u00a0h. The hour meter cannot go backwards.')
    use('fr-FR')
    expect(lastReadingHint({ minHours: 12500 })).toContain('12\u202f500\u00a0h')
  })
})

describe('the months the Home timeline names', () => {
  it.each([
    ['en-US', ['Dec', 'Jan', 'Feb', 'Mar']],
    ['en-FR', ['Dec', 'Jan', 'Feb', 'Mar']],
    ['fr-FR', ['d\u00e9c.', 'janv.', 'f\u00e9vr.', 'mars']],
    ['fr-US', ['d\u00e9c.', 'janv.', 'f\u00e9vr.', 'mars']],
    ['es-ES', ['dic', 'ene', 'feb', 'mar']],
    ['es-MX', ['dic', 'ene', 'feb', 'mar']],
  ])('%s', (locale, expected) => {
    use(locale)
    const { axis } = comingUpTimeline([], { period: 3, today: '2026-12-15', showLate: false, unfolded: false })
    expect(axis.months.map(m => m.label)).toEqual(expected)
  })
})

describe('names sorted by the rules of the language in use', () => {
  const NAMES = ['Oca', 'Ñandú', 'Nube']
  const named = NAMES.map((name, i) => ({ id: i + 1, name }))
  const SPANISH = ['Nube', 'Ñandú', 'Oca']
  const ENGLISH = ['Ñandú', 'Nube', 'Oca']
  const namesOf = (ids: readonly number[]) => ids.map(id => NAMES[id - 1])
  const none: typeof named = []

  const orders: [string, () => string[]][] = [
    ['the Equipments list', () => equipmentList(none, named).map(e => e.kind === 'equipment' ? e.equipment.name : e.group.name!)],
    ['the groups', () => equipmentList(named, none).map(e => e.kind === 'group' ? e.group.name : e.equipment.name!)],
    ['tasks of equal urgency', () => [...named].sort(byUrgency).map(t => t.name)],
    ['the tasks of an equipment out of service', () => taskRowsInOrder(named, true).map(t => t.name)],
    ['the report by name', () => namesOf(sortedOrder('name', named, []))],
    ['the report of an equipment out of service', () => namesOf(defaultReportPrefs({ decommissionedAt: '2026-01-01' }, named, 'en').order)],
    ["Home's equipment cards", () => homeEquipmentCards(named, [], 3).map(e => e.name!)],
    ['the hour meters', () => hourMeterRows(named.map(e => ({ ...e, tracksHours: true })), []).map(r => r.name)],
    ['Coming up on one date', () => comingUpTimeline(
      named.map(t => ({ ...t, dueStatus: 'ok' as const, dueTrigger: 'months' as const, dueInDays: 10, nextDueDate: '2026-03-25' })),
      { period: 3, today: '2026-03-15', showLate: false, unfolded: true },
    ).lines.map(l => l.name)],
  ]

  it.each(orders)('%s', (_, order) => {
    use('es-ES')
    expect(order()).toEqual(SPANISH)
    use('en-US')
    expect(order()).toEqual(ENGLISH)
  })

  it('picks the first of the names for the next hours and the first equipment', () => {
    const pair = [{ id: 1, name: 'Ñandú' }, { id: 2, name: 'Nube' }]
    const tasks = pair.map(t => ({ ...t, hoursInterval: 100, dueInHours: 40, dueStatus: 'ok' as const }))
    use('es-ES')
    expect(nextHourTask(tasks)?.name).toBe('Nube')
    expect(emptySpaceAdd('boat', pair).href).toBe('/s/boat/equipments/2')
    use('en-US')
    expect(nextHourTask(tasks)?.name).toBe('Ñandú')
    expect(emptySpaceAdd('boat', pair).href).toBe('/s/boat/equipments/1')
  })

  it('ignores case in the Equipments list, then follows the order of creation', () => {
    const entries = equipmentList([], [{ id: 2, name: 'winch' }, { id: 1, name: 'Winch' }, { id: 3, name: 'Équipet' }, { id: 4, name: 'Fridge' }])
    expect(entries.map(e => e.kind === 'equipment' && e.equipment.id)).toEqual([3, 4, 1, 2])
  })
})

describe('space names, which the server orders without knowing the language', () => {
  const spaces = ['Fridge', 'Winch', 'Équipet'].map(name => ({ slug: name.toLowerCase(), name, role: 'owner' as const }))
  const sorted = ['Équipet', 'Fridge', 'Winch']

  it('are sorted in the switcher and in Settings', () => {
    expect(switcherEntries(spaces, null).map(e => e.name)).toEqual(sorted)
    expect(spaceRowsOf(spaces).map(r => r.name)).toEqual(sorted)
  })

  it('are sorted on the AI agents page, for a token and for a new one', async () => {
    const token = { id: 1, name: 'Claude', level: 'read', spaces, expiresAt: null, ended: false, lastUsedOn: null }
    const loaded = await loadAgents({
      accounts: {
        getSession: async () => ({ open: false, account: { username: 'alice', mcpEnabled: true } }),
        listAccessTokens: async () => [token],
      },
      spaces: { listSpaces: async () => spaces },
    } as unknown as AgentsApis)
    expect(loaded.kind === 'ready' && loaded.tokens[0].spaces).toBe(sorted.join(', '))
    expect(loaded.kind === 'ready' && loaded.spaces.map(s => s.name)).toEqual(sorted)
  })

  it("keep the server's order between names that differ only by case", () => {
    const alike = [{ slug: 'boat', name: 'Boat', role: 'owner' as const }, { slug: 'boat-2', name: 'boat', role: 'owner' as const }]
    expect(switcherEntries(alike, null).map(e => e.slug)).toEqual(['boat', 'boat-2'])
  })
})
