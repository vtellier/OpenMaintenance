import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import {
  datesButtonText, filterValue, hasFilter, HISTORY_PAGE_SIZE, historyCommentStart, historyEmptyState, historyFiltersOf, historyHref,
  historyItemSubtitle, historyList, type HistoryFilters, historyLoadError, historyYearSections, inDateRange,
  parseFilterValue, sameFilters, stashHistoryView, stashedHistoryView, clearStashedHistoryView, visibleHistoryRows,
} from '@/lib/history'

// The History screen's list, rows and filters (doc/gui/history.md).

const ids = (list: { id?: number }[]) => list.map(inv => inv.id)

describe('the equipment filter value', () => {
  it('is "" for all equipments, "<id>" for an equipment, "g:<id>" for a group', () => {
    expect(filterValue(null)).toBe('')
    expect(filterValue({ equipmentId: 7 })).toBe('7')
    expect(filterValue({ groupId: 3 })).toBe('g:3')
  })

  it('reads back the filter it stands for', () => {
    for (const filter of [null, { equipmentId: 7 }, { groupId: 3 }, { equipmentId: 0 }, { groupId: 0 }]) {
      expect(parseFilterValue(filterValue(filter))).toEqual(filter)
    }
  })

  it('never reads a group id as an equipment id, or the other way round', () => {
    expect(parseFilterValue('3')).toEqual({ equipmentId: 3 })
    expect(parseFilterValue('g:3')).toEqual({ groupId: 3 })
  })

  it('reads a value it cannot make sense of as all equipments', () => {
    expect(parseFilterValue('')).toBeNull()
    expect(parseFilterValue('g:')).toBeNull()
    expect(parseFilterValue('g:abc')).toBeNull()
    expect(parseFilterValue('abc')).toBeNull()
  })

  // parseInt reads the leading digits: today a trailing junk is ignored.
  it('reads the leading digits of a value', () => {
    expect(parseFilterValue('12abc')).toEqual({ equipmentId: 12 })
    expect(parseFilterValue('g:4x')).toEqual({ groupId: 4 })
  })
})

describe('inDateRange', () => {
  const interventions = [
    { id: 1, date: '2026-01-31' },
    { id: 2, date: '2026-02-01' },
    { id: 3, date: '2026-02-15' },
    { id: 4, date: '2026-02-28' },
    { id: 5, date: '2026-03-01' },
    { id: 6 },
  ]

  it('keeps everything, undated included, with no range', () => {
    expect(ids(inDateRange(interventions, '', ''))).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('includes both ends of the range', () => {
    expect(ids(inDateRange(interventions, '2026-02-01', '2026-02-28'))).toEqual([2, 3, 4])
  })

  it('leaves an end open when it is not set', () => {
    expect(ids(inDateRange(interventions, '2026-02-28', ''))).toEqual([4, 5])
    expect(ids(inDateRange(interventions, '', '2026-02-01'))).toEqual([1, 2])
  })

  it('leaves out the undated interventions once an end is set', () => {
    expect(ids(inDateRange(interventions, '2000-01-01', ''))).not.toContain(6)
    expect(ids(inDateRange(interventions, '', '2999-12-31'))).not.toContain(6)
  })

  it('keeps a single day', () => {
    expect(ids(inDateRange(interventions, '2026-02-15', '2026-02-15'))).toEqual([3])
  })

  it('keeps nothing for a range that ends before it starts', () => {
    expect(inDateRange(interventions, '2026-02-28', '2026-02-01')).toEqual([])
  })
})

describe('historyList', () => {
  const equipments = [
    { id: 1, name: 'Port winch', groupId: 10 },
    { id: 2, name: 'Main engine' },
  ]
  const tasks = [
    { id: 100, name: 'Grease', equipmentId: 1 },
    { id: 200, name: 'Oil change', equipmentId: 2 },
  ]
  const interventions = [
    { id: 1, taskId: 100, equipmentId: 1, date: '2026-03-01' },
    { id: 2, taskId: 200, equipmentId: 2, date: '2026-05-10' },
    { id: 3, equipmentId: 1, exceptionalLabel: 'Broken pawl', date: '2026-04-02' },
    { id: 4, taskId: 200, equipmentId: 2, date: '2026-01-15' },
  ]

  it('lists every intervention newest first with no filter', () => {
    expect(ids(historyList(interventions, { filter: null, from: '', to: '' }, equipments, tasks))).toEqual([2, 3, 1, 4])
  })

  it('applies the equipment filter and the date range together', () => {
    expect(ids(historyList(interventions, { filter: { equipmentId: 2 }, from: '2026-02-01', to: '' }, equipments, tasks))).toEqual([2])
    expect(ids(historyList(interventions, { filter: { groupId: 10 }, from: '', to: '2026-03-31' }, equipments, tasks))).toEqual([1])
  })

  it('is empty when nothing matches, or nothing is logged', () => {
    expect(historyList(interventions, { filter: { equipmentId: 2 }, from: '2026-06-01', to: '' }, equipments, tasks)).toEqual([])
    expect(historyList([], { filter: null, from: '', to: '' }, equipments, tasks)).toEqual([])
  })

  it('returns a new list and leaves the one given unchanged', () => {
    const list = historyList(interventions, { filter: null, from: '', to: '' }, equipments, tasks)
    expect(list).not.toBe(interventions)
    expect(ids(interventions)).toEqual([1, 2, 3, 4])
  })
})

describe('historyFiltersOf: the filters in the address', () => {
  it('reads no filter from the plain address', () => {
    expect(historyFiltersOf('')).toEqual({ filter: null, from: '', to: '' })
    expect(historyFiltersOf('?')).toEqual({ filter: null, from: '', to: '' })
  })

  it('reads an equipment, a group and the date range', () => {
    expect(historyFiltersOf('?equipment=4')).toEqual({ filter: { equipmentId: 4 }, from: '', to: '' })
    expect(historyFiltersOf('?group=2')).toEqual({ filter: { groupId: 2 }, from: '', to: '' })
    expect(historyFiltersOf('?from=2025-01-01&to=2025-12-31')).toEqual({ filter: null, from: '2025-01-01', to: '2025-12-31' })
    expect(historyFiltersOf('?equipment=4&from=2025-01-01')).toEqual({ filter: { equipmentId: 4 }, from: '2025-01-01', to: '' })
  })

  it('ignores a value it cannot read', () => {
    expect(historyFiltersOf('?equipment=abc').filter).toBeNull()
    expect(historyFiltersOf('?equipment=0').filter).toBeNull()
    expect(historyFiltersOf('?equipment=-3').filter).toBeNull()
    expect(historyFiltersOf('?group=2.5').filter).toBeNull()
    expect(historyFiltersOf('?from=2025-13-01').from).toBe('')
    expect(historyFiltersOf('?from=yesterday').from).toBe('')
    expect(historyFiltersOf('?to=2025-02-30').to).toBe('')
  })

  it('reads an equipment before a group when the address names both', () => {
    expect(historyFiltersOf('?equipment=4&group=2').filter).toEqual({ equipmentId: 4 })
  })
})

describe('historyHref: the address of the filters', () => {
  it('is the plain History address with no filter', () => {
    expect(historyHref('our-boat', { filter: null, from: '', to: '' })).toBe('/s/our-boat/history')
  })

  it('names the equipment, the group and the date range', () => {
    expect(historyHref('our-boat', { filter: { equipmentId: 4 }, from: '', to: '' })).toBe('/s/our-boat/history?equipment=4')
    expect(historyHref('our-boat', { filter: { groupId: 2 }, from: '', to: '' })).toBe('/s/our-boat/history?group=2')
    expect(historyHref('our-boat', { filter: null, from: '2025-01-01', to: '2025-12-31' }))
      .toBe('/s/our-boat/history?from=2025-01-01&to=2025-12-31')
    expect(historyHref('our-boat', { filter: { equipmentId: 4 }, from: '2025-01-01', to: '' }))
      .toBe('/s/our-boat/history?equipment=4&from=2025-01-01')
  })

  it('is read back by historyFiltersOf', () => {
    const all: HistoryFilters[] = [
      { filter: null, from: '', to: '' },
      { filter: { equipmentId: 4 }, from: '', to: '' },
      { filter: { groupId: 2 }, from: '', to: '' },
      { filter: null, from: '2025-01-01', to: '' },
      { filter: null, from: '', to: '2025-12-31' },
      { filter: { equipmentId: 4 }, from: '2025-01-01', to: '2025-12-31' },
    ]
    for (const filters of all) {
      const href = historyHref('our-boat', filters)
      const query = href.includes('?') ? href.slice(href.indexOf('?')) : ''
      expect(historyFiltersOf(query)).toEqual(filters)
    }
  })
})

describe('datesButtonText: what the Dates button says it holds', () => {
  it('says "Dates" with no date set', () => {
    expect(datesButtonText({ filter: null, from: '', to: '' })).toBe('Dates')
  })

  it('says "Since <day>" with a from date', () => {
    expect(datesButtonText({ filter: null, from: '2025-01-01', to: '' })).toBe('Since Jan 1, 2025')
  })

  it('says "Until <day>" with a to date', () => {
    expect(datesButtonText({ filter: null, from: '', to: '2025-12-31' })).toBe('Until Dec 31, 2025')
  })

  it('says both days with a from and a to date', () => {
    expect(datesButtonText({ filter: null, from: '2025-01-01', to: '2025-12-31' })).toBe('Jan 1, 2025 – Dec 31, 2025')
  })
})

describe('historyYearSections: one section per year', () => {
  it('groups the rows of a newest-first list by their year, newest year first', () => {
    const list = [
      { id: 1, date: '2026-03-01' },
      { id: 2, date: '2026-01-15' },
      { id: 3, date: '2025-12-31' },
      { id: 4, date: '2025-01-01' },
      { id: 5, date: '2024-06-30' },
    ]
    const sections = historyYearSections(list)
    expect(sections.map(s => s.year)).toEqual(['2026', '2025', '2024'])
    expect(sections.map(s => ids(s.rows))).toEqual([[1, 2], [3, 4], [5]])
  })

  it('is empty for an empty list', () => {
    expect(historyYearSections([])).toEqual([])
  })

  it('puts undated rows in a last section with no year', () => {
    const sections = historyYearSections([{ id: 1, date: '2026-03-01' }, { id: 2 }])
    expect(sections.map(s => s.year)).toEqual(['2026', ''])
    expect(ids(sections[1].rows)).toEqual([2])
  })
})

describe('visibleHistoryRows: the first 50 rows, then Show more', () => {
  const list = Array.from({ length: 120 }, (_, i) => ({ id: i + 1 }))

  it('shows the first 50 rows until Show more is asked', () => {
    expect(HISTORY_PAGE_SIZE).toBe(50)
    expect(ids(visibleHistoryRows(list, false))).toHaveLength(50)
    expect(ids(visibleHistoryRows(list, false))[0]).toBe(1)
    expect(ids(visibleHistoryRows(list, false))[49]).toBe(50)
  })

  it('shows every row once Show more is asked', () => {
    expect(ids(visibleHistoryRows(list, true))).toHaveLength(120)
  })

  it('shows a short list whole', () => {
    expect(ids(visibleHistoryRows(list.slice(0, 3), false))).toEqual([1, 2, 3])
  })
})

describe('historyItemSubtitle: its equipment and the start of its comment', () => {
  const equipments = [{ id: 1, name: 'Port winch' }, { id: 2, name: 'Main engine' }, { id: 3 }]
  const tasks = [
    { id: 100, name: 'Grease', equipmentId: 1 },
    { id: 200, name: 'Oil change', equipmentId: 2 },
    { id: 300, name: 'Orphan task' },
    { id: 400, name: 'Ghost task', equipmentId: 99 },
  ]

  it("names a standard intervention's equipment, from its task", () => {
    expect(historyItemSubtitle({ taskId: 100, equipmentId: 1 }, equipments, tasks)).toBe('Port winch')
  })

  it("names a one-off repair's own equipment", () => {
    expect(historyItemSubtitle({ equipmentId: 2, exceptionalLabel: 'Broken belt' }, equipments, tasks)).toBe('Main engine')
  })

  it('adds the start of the comment after the equipment', () => {
    expect(historyItemSubtitle({ taskId: 100, equipmentId: 1, comments: 'All greased' }, equipments, tasks))
      .toBe('Port winch · All greased')
  })

  it('cuts a long comment at 46 characters, with an ellipsis', () => {
    const long = 'a'.repeat(60)
    expect(historyItemSubtitle({ taskId: 100, equipmentId: 1, comments: long }, equipments, tasks))
      .toBe('Port winch · ' + 'a'.repeat(46) + '…')
    expect(historyItemSubtitle({ taskId: 100, equipmentId: 1, comments: 'a'.repeat(46) }, equipments, tasks))
      .toBe('Port winch · ' + 'a'.repeat(46))
  })

  it('leaves out what is unknown or unnamed', () => {
    expect(historyItemSubtitle({ taskId: 200 }, equipments, tasks)).toBe('Main engine')
    expect(historyItemSubtitle({ taskId: 300 }, equipments, tasks)).toBe('')
    expect(historyItemSubtitle({ taskId: 400 }, equipments, tasks)).toBe('')
    expect(historyItemSubtitle({ taskId: 999, equipmentId: 1 }, equipments, tasks)).toBe('')
    expect(historyItemSubtitle({ equipmentId: 3, exceptionalLabel: 'Dent' }, equipments, tasks)).toBe('')
    expect(historyItemSubtitle({ equipmentId: 99 }, equipments, tasks)).toBe('')
    expect(historyItemSubtitle({ equipmentId: 99, comments: 'Note' }, equipments, tasks)).toBe('Note')
  })
})

describe('historyCommentStart: the start of a comment a row shows', () => {
  it('is empty without a comment', () => {
    expect(historyCommentStart(undefined)).toBe('')
    expect(historyCommentStart(null)).toBe('')
    expect(historyCommentStart('')).toBe('')
  })

  it('is the whole comment when it is short enough', () => {
    expect(historyCommentStart('All greased')).toBe('All greased')
    expect(historyCommentStart('a'.repeat(46))).toBe('a'.repeat(46))
  })

  it('cuts a long comment at 46 characters, with an ellipsis', () => {
    expect(historyCommentStart('a'.repeat(47))).toBe('a'.repeat(46) + '…')
    expect(historyCommentStart('a'.repeat(60))).toBe('a'.repeat(46) + '…')
  })
})

describe('hasFilter', () => {
  it('is false with no equipment, group or date set', () => {
    expect(hasFilter({ filter: null, from: '', to: '' })).toBe(false)
  })

  it('is true with an equipment, a group, or either end of the date range', () => {
    expect(hasFilter({ filter: { equipmentId: 1 }, from: '', to: '' })).toBe(true)
    expect(hasFilter({ filter: { groupId: 2 }, from: '', to: '' })).toBe(true)
    expect(hasFilter({ filter: null, from: '2026-01-01', to: '' })).toBe(true)
    expect(hasFilter({ filter: null, from: '', to: '2026-01-01' })).toBe(true)
  })
})

describe('historyEmptyState', () => {
  const noFilter: HistoryFilters = { filter: null, from: '', to: '' }

  it('says nothing is logged yet and offers to add the first equipment when there is none', () => {
    expect(historyEmptyState({ interventionCount: 0, equipmentCount: 0, filters: noFilter }))
      .toEqual({ text: 'Nothing logged yet. Work you log appears here.', action: 'add-equipment' })
  })

  // #170: it said the filters match nothing.
  it('says nothing is logged yet and offers Log work when equipments exist but none is logged', () => {
    expect(historyEmptyState({ interventionCount: 0, equipmentCount: 3, filters: noFilter }))
      .toEqual({ text: 'Nothing logged yet. Work you log appears here.', action: 'log-work' })
  })

  it('says the filters match nothing when a filter is set, even with nothing logged', () => {
    expect(historyEmptyState({ interventionCount: 0, equipmentCount: 3, filters: { filter: { groupId: 2 }, from: '', to: '' } }))
      .toEqual({ text: 'Nothing matches these filters.', action: 'clear-filters' })
    expect(historyEmptyState({ interventionCount: 0, equipmentCount: 0, filters: { filter: null, from: '2026-01-01', to: '' } }))
      .toEqual({ text: 'Nothing matches these filters.', action: 'clear-filters' })
  })

  it('says the filters match nothing when interventions exist', () => {
    expect(historyEmptyState({ interventionCount: 5, equipmentCount: 3, filters: { filter: { equipmentId: 1 }, from: '', to: '' } }))
      .toEqual({ text: 'Nothing matches these filters.', action: 'clear-filters' })
  })
})

describe('the view stashed over a full page load', () => {
  // A row opens the past-work page on a full page load: the list's state is
  // stashed before leaving and restored at the same address.
  const store = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  })

  it('reads back what was stashed for the same address, and nothing for another', () => {
    store.clear()
    expect(stashedHistoryView('/s/my-space/history')).toBeNull()
    stashHistoryView('/s/my-space/history?equipment=4', { showAll: true, scrollY: 600 })
    expect(stashedHistoryView('/s/my-space/history?equipment=4')).toEqual({ showAll: true, scrollY: 600 })
    expect(stashedHistoryView('/s/my-space/history')).toBeNull()
    clearStashedHistoryView()
    expect(stashedHistoryView('/s/my-space/history?equipment=4')).toBeNull()
  })

  it('reads a malformed stash as none', () => {
    store.clear()
    store.set('openmaintenance:history-view', 'not json')
    expect(stashedHistoryView('/s/my-space/history')).toBeNull()
  })
})

describe('sameFilters: whether two filter sets name the same equipment or group and the same days', () => {
  const none: HistoryFilters = { filter: null, from: '', to: '' }

  it('is true when the equipment or group and both days are the same', () => {
    expect(sameFilters(none, none)).toBe(true)
    expect(sameFilters(
      { filter: { equipmentId: 4 }, from: '2026-01-01', to: '' },
      { filter: { equipmentId: 4 }, from: '2026-01-01', to: '' },
    )).toBe(true)
    expect(sameFilters(
      { filter: { groupId: 2 }, from: '', to: '2026-12-31' },
      { filter: { groupId: 2 }, from: '', to: '2026-12-31' },
    )).toBe(true)
  })

  it('is false when the equipment, the group or either day differs', () => {
    expect(sameFilters(none, { filter: { equipmentId: 4 }, from: '', to: '' })).toBe(false)
    // An equipment and a group never name the same filter, whatever their id.
    expect(sameFilters({ filter: { equipmentId: 4 }, from: '', to: '' }, { filter: { groupId: 4 }, from: '', to: '' })).toBe(false)
    expect(sameFilters({ filter: null, from: '2026-01-01', to: '' }, none)).toBe(false)
    expect(sameFilters(none, { filter: null, from: '', to: '2026-01-01' })).toBe(false)
  })
})

describe('the History texts resolve when called, so a language change changes them', () => {
  const FR = {
    'Dates': 'Dates',
    'Since {date}': 'Depuis le {date}',
    'Until {date}': 'Jusqu’au {date}',
    '{from} – {to}': 'Du {from} au {to}',
    'Nothing matches these filters.': 'Aucun job ne correspond à ces filtres.',
    'Nothing logged yet. Work you log appears here.': 'Rien d’enregistré pour le moment. Le travail enregistré apparaîtra ici.',
    'Failed to load history': 'Échec du chargement de l’historique',
  }

  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: FR })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('resolves the Dates button text with its values inside', () => {
    expect(datesButtonText({ filter: null, from: '', to: '' })).toBe('Dates')
    expect(datesButtonText({ filter: null, from: '2025-01-01', to: '' })).toBe('Depuis le 1 janv. 2025')
    expect(datesButtonText({ filter: null, from: '', to: '2025-12-31' })).toBe('Jusqu’au 31 déc. 2025')
    expect(datesButtonText({ filter: null, from: '2025-01-01', to: '2025-12-31' })).toBe('Du 1 janv. 2025 au 31 déc. 2025')
  })

  it('resolves the empty states in the language in use', () => {
    expect(historyEmptyState({ interventionCount: 0, equipmentCount: 0, filters: { filter: null, from: '', to: '' } }))
      .toEqual({ text: 'Rien d’enregistré pour le moment. Le travail enregistré apparaîtra ici.', action: 'add-equipment' })
    expect(historyEmptyState({ interventionCount: 0, equipmentCount: 3, filters: { filter: { groupId: 2 }, from: '', to: '' } }))
      .toEqual({ text: 'Aucun job ne correspond à ces filtres.', action: 'clear-filters' })
  })

  it('resolves the load error in the language in use', () => {
    expect(historyLoadError()).toBe('Échec du chargement de l’historique')
  })
})
