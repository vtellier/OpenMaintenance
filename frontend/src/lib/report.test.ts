import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { messages as es } from '@/locales/es/messages'
import {
  buildReport,
  clearReportPrefs,
  defaultReportPrefs,
  defaultReportTitle,
  formatReportDate,
  formatReportHours,
  interventionCountText,
  interventionDays,
  formatReportNumber,
  readReportPrefs,
  reconcileReportPrefs,
  reportHours,
  reportLoadError,
  reportLangOf,
  reportSelectionText,
  reportShortcutDisabled,
  sortedOrder,
  storedTitle,
  writeReportPrefs,
} from '@/lib/report'
import type { ReportPrefs } from '@/lib/report'
import { reportText } from '@/lib/reportStrings'
import type { PrefsStorage } from '@/lib/browserStorage'
import type { EquipmentRow, InterventionRow, TaskRow } from '@/lib/rows'
import type { ReportKey } from '@/lib/reportStrings'

// The equipment report's rules (doc/gui/report.md).

const equipment: EquipmentRow = { id: 7, name: 'Main Engine', icon: '🔧', tracksHours: true, hours: 1492 }
const decommissioned: EquipmentRow = { ...equipment, decommissionedAt: '2026-01-10' }

function task(id: number, name: string, extra: Partial<TaskRow> = {}): TaskRow {
  return { id, equipmentId: 7, name, kind: 'interval', monthsInterval: 12, ...extra }
}

const overdueTask = task(1, 'Oil change', { dueStatus: 'overdue', urgency: 2 })
const dueSoonTask = task(2, 'Impeller', { dueStatus: 'due_soon', urgency: 0.9 })
const okTask = task(3, 'Anodes', { dueStatus: 'ok', urgency: 0.2 })
const okTask2 = task(4, 'Belt', { dueStatus: 'ok', urgency: 0.5 })
// byUrgency order: overdue, due soon, then ok by urgency (highest first).
const sortedTasks = [overdueTask, dueSoonTask, okTask2, okTask]

function fakeStorage(initial: Record<string, string> = {}): PrefsStorage & { data: Record<string, string> } {
  const data = { ...initial }
  return {
    data,
    getItem: key => data[key] ?? null,
    setItem: (key, value) => { data[key] = value },
    removeItem: key => { delete data[key] },
  }
}

function interventionOn(id: number, taskId: number, date: string, extra: Partial<InterventionRow> = {}): InterventionRow {
  return { id, taskId, date, ...extra }
}

describe('reportLangOf', () => {
  it('maps the primary subtag of the browser language to a report language', () => {
    expect(reportLangOf('fr-CA')).toBe('fr')
    expect(reportLangOf('de')).toBe('de')
    expect(reportLangOf('ES-mx')).toBe('es')
    expect(reportLangOf('en-GB')).toBe('en')
  })

  it('falls back to English', () => {
    expect(reportLangOf('pt-BR')).toBe('en')
    expect(reportLangOf(undefined)).toBe('en')
    expect(reportLangOf('')).toBe('en')
  })
})

describe('defaultReportPrefs', () => {
  it('selects the overdue and due soon tasks, in urgency order, and orders all of them', () => {
    const prefs = defaultReportPrefs(equipment, sortedTasks)

    expect(prefs.selected).toEqual([1, 2])
    expect(prefs.order).toEqual([1, 2, 4, 3])
  })

  it('selects an incomplete task too, before the due soon ones (#103)', () => {
    const unknown = task(9, 'Cartridge', { kind: 'expiry', dueStatus: 'incomplete', missing: ['expiry_date'] })
    expect(defaultReportPrefs(equipment, [...sortedTasks, unknown]).selected).toEqual([1, 9, 2])
  })

  it('selects every task of a decommissioned equipment, in name order', () => {
    const tasks = [task(3, 'Zinc'), task(1, 'Oil change'), task(2, 'Belt')]

    const prefs = defaultReportPrefs(decommissioned, tasks)

    expect(prefs.order).toEqual([2, 1, 3])
    expect(prefs.selected).toEqual([2, 1, 3])
  })
})

describe('the default report language follows the app, not the browser', () => {
  const catalogs = { en, fr, es }

  afterEach(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it.each([
    ['en-US', 'en'],
    ['fr-FR', 'fr'],
    ['es-ES', 'es'],
  ])('starts in the app language %s, with the default title, no subtitle, no day, no comments', (locale, lang) => {
    const language = locale.split('-')[0] as keyof typeof catalogs
    i18n.loadAndActivate({ locale, messages: catalogs[language] })

    expect(defaultReportPrefs(equipment, sortedTasks)).toEqual({
      lang,
      title: null,
      subtitle: '',
      order: [1, 2, 4, 3],
      selected: [1, 2],
      days: [],
      comments: false,
    })
  })
})

describe('the decommissioned check', () => {
  it('agrees with the app: an empty decommissioning date is no decommissioning', () => {
    const emptyDate = { ...equipment, decommissionedAt: '' as EquipmentRow['decommissionedAt'] }
    const tasks = [okTask, overdueTask]

    expect(defaultReportPrefs(emptyDate, tasks).selected).toEqual([1])
    expect(documentOf([overdueTask], { equipment: emptyDate }).meta).not.toContain('ecommissioned')
  })
})

describe('the report title', () => {
  it('is the icon and the name', () => {
    expect(defaultReportTitle(equipment)).toBe('🔧 Main Engine')
  })

  it('is stored as null when emptied or when it equals the default, so a rename updates the report', () => {
    expect(storedTitle('', equipment)).toBeNull()
    expect(storedTitle('   ', equipment)).toBeNull()
    expect(storedTitle('🔧 Main Engine', equipment)).toBeNull()
  })

  it('is stored as typed otherwise', () => {
    expect(storedTitle('Yard quote', equipment)).toBe('Yard quote')
  })
})

describe('reconcileReportPrefs', () => {
  const defaults = defaultReportPrefs(equipment, sortedTasks)
  const saved: ReportPrefs = {
    lang: 'fr',
    title: 'Moteur',
    subtitle: 'Voilier',
    order: [3, 1, 4, 2],
    selected: [3, 2],
    days: ['2025-05-26', '2025-06-01'],
    comments: true,
  }
  const days = ['2025-06-01', '2025-05-26']

  it('keeps what was saved when nothing changed', () => {
    expect(reconcileReportPrefs({ v: 1, ...saved }, defaults, sortedTasks, days)).toEqual(saved)
  })

  it('drops a task that is gone', () => {
    const tasks = sortedTasks.filter(t => t.id !== 3)

    const prefs = reconcileReportPrefs({ v: 1, ...saved }, defaults, tasks, days)

    expect(prefs.order).toEqual([1, 4, 2])
    expect(prefs.selected).toEqual([2])
  })

  it('appends a new task at the end, unselected, in urgency order', () => {
    const newer = task(9, 'Zinc', { dueStatus: 'overdue', urgency: 5 })
    const newest = task(10, 'Filter', { dueStatus: 'ok', urgency: 0.1 })
    const tasks = [newer, ...sortedTasks, newest]

    const prefs = reconcileReportPrefs({ v: 1, ...saved }, defaults, tasks, days)

    expect(prefs.order).toEqual([3, 1, 4, 2, 9, 10])
    expect(prefs.selected).toEqual([3, 2])
  })

  it('drops a day with no intervention any more', () => {
    const prefs = reconcileReportPrefs({ v: 1, ...saved }, defaults, sortedTasks, ['2025-06-01'])

    expect(prefs.days).toEqual(['2025-06-01'])
  })

  it('ignores a duplicate id', () => {
    const prefs = reconcileReportPrefs({ v: 1, ...saved, order: [3, 3, 1, 4, 2], selected: [3, 3] }, defaults, sortedTasks, days)

    expect(prefs.order).toEqual([3, 1, 4, 2])
    expect(prefs.selected).toEqual([3])
  })

  it.each([
    ['another version', { v: 2, ...saved }],
    ['no version', { ...saved }],
    ['null', null],
    ['a string', 'text'],
    ['an unknown language', { v: 1, ...saved, lang: 'pt' }],
    ['a title that is a number', { v: 1, ...saved, title: 3 }],
    ['an order that is not a list', { v: 1, ...saved, order: 'x' }],
    ['an order of strings', { v: 1, ...saved, order: ['1'] }],
    ['a selection of strings', { v: 1, ...saved, selected: ['3'] }],
    ['days that are not dates', { v: 1, ...saved, days: ['yesterday'] }],
    ['comments that are not a boolean', { v: 1, ...saved, comments: 'yes' }],
    ['a missing field', { v: 1, lang: 'fr' }],
  ])('gives the defaults for %s', (_name, value) => {
    expect(reconcileReportPrefs(value, defaults, sortedTasks, days)).toEqual(defaults)
  })
})

describe('the remembered preferences', () => {
  const defaults = defaultReportPrefs(equipment, sortedTasks)
  const days = ['2025-05-26']
  const prefs: ReportPrefs = { ...defaults, lang: 'es', title: null, order: [2, 1, 4, 3], selected: [2], days }

  it('are kept per equipment under openmaintenance:report:<id>, with a version', () => {
    const storage = fakeStorage()

    writeReportPrefs(storage, 7, prefs)

    expect(Object.keys(storage.data)).toEqual(['openmaintenance:report:7'])
    expect(JSON.parse(storage.data['openmaintenance:report:7'])).toEqual({ v: 1, ...prefs })
  })

  it('are read back, reconciled', () => {
    const storage = fakeStorage()
    writeReportPrefs(storage, 7, prefs)

    expect(readReportPrefs(storage, 7, defaults, sortedTasks, days)).toEqual(prefs)
    expect(readReportPrefs(storage, 7, defaults, sortedTasks, [])).toEqual({ ...prefs, days: [] })
  })

  it('are the defaults for another equipment, and when nothing was saved', () => {
    const storage = fakeStorage()
    writeReportPrefs(storage, 7, prefs)

    expect(readReportPrefs(storage, 8, defaults, sortedTasks, days)).toEqual(defaults)
    expect(readReportPrefs(fakeStorage(), 7, defaults, sortedTasks, days)).toEqual(defaults)
  })

  it('are the defaults when the stored text is not JSON', () => {
    const storage = fakeStorage({ 'openmaintenance:report:7': '{not json' })

    expect(readReportPrefs(storage, 7, defaults, sortedTasks, days)).toEqual(defaults)
  })

  it('are cleared by Reset', () => {
    const storage = fakeStorage()
    writeReportPrefs(storage, 7, prefs)

    clearReportPrefs(storage, 7)

    expect(storage.data).toEqual({})
  })

  it('never throw when the storage does', () => {
    const broken: PrefsStorage = {
      getItem: () => { throw new Error('denied') },
      setItem: () => { throw new Error('denied') },
      removeItem: () => { throw new Error('denied') },
    }

    expect(() => writeReportPrefs(broken, 7, prefs)).not.toThrow()
    expect(() => clearReportPrefs(broken, 7)).not.toThrow()
    expect(readReportPrefs(broken, 7, defaults, sortedTasks, days)).toEqual(defaults)
  })
})

describe('sortedOrder', () => {
  const urgent = task(1, 'Oil change', { dueStatus: 'overdue', urgency: 2 })
  const soon = task(2, 'Impeller', { dueStatus: 'due_soon', urgency: 0.9 })
  const fine = task(3, 'Anodes', { dueStatus: 'ok', urgency: 0.2 })
  const never = task(4, 'Belt', { dueStatus: 'ok', urgency: 0.1 })
  const alsoNever = task(5, 'Zinc', { dueStatus: 'overdue', urgency: 3 })
  const tasks = [fine, never, soon, alsoNever, urgent]
  const interventions = [
    interventionOn(10, 1, '2025-03-01'),
    interventionOn(11, 1, '2025-08-01'),
    interventionOn(12, 2, '2025-01-15'),
    interventionOn(13, 3, '2025-06-01'),
  ]

  it('sorts by urgency', () => {
    expect(sortedOrder('urgency', tasks, interventions)).toEqual([5, 1, 2, 3, 4])
  })

  it('sorts by oldest intervention, tasks never logged first', () => {
    // Never logged: 4 and 5, by urgency. Then 2 (Jan), 3 (Jun), 1 (Aug: its last).
    expect(sortedOrder('oldest', tasks, interventions)).toEqual([5, 4, 2, 3, 1])
  })

  it('breaks a tie between the same last dates by urgency', () => {
    const same = [interventionOn(20, 3, '2025-06-01'), interventionOn(21, 1, '2025-06-01')]

    expect(sortedOrder('oldest', [fine, urgent], same)).toEqual([1, 3])
  })

  it('sorts by name, then id', () => {
    const twin = task(6, 'Anodes')

    expect(sortedOrder('name', [...tasks, twin], interventions)).toEqual([3, 6, 4, 2, 1, 5])
  })

  it('does not change the tasks given', () => {
    const copy = [...tasks]

    sortedOrder('name', tasks, interventions)

    expect(tasks).toEqual(copy)
  })
})

describe('formats', () => {
  it('writes a date in the report language', () => {
    expect(formatReportDate('2025-05-26', 'fr')).toBe('26 mai 2025')
    expect(formatReportDate('2025-05-26', 'en')).toBe('May 26, 2025')
    expect(formatReportDate('2025-05-26', 'de')).toBe('26. Mai 2025')
  })

  it('does not shift a date to the day before or after, in any timezone', () => {
    // The Vitest projects run this file under UTC, Paris, Kiritimati (UTC+14) and Pago Pago (UTC-11).
    for (const [date, fr, en] of [
      ['2025-01-01', '1 janv. 2025', 'Jan 1, 2025'],
      ['2025-12-31', '31 déc. 2025', 'Dec 31, 2025'],
      ['2024-02-29', '29 févr. 2024', 'Feb 29, 2024'],
    ]) {
      expect(formatReportDate(date, 'fr')).toBe(fr)
      expect(formatReportDate(date, 'en')).toBe(en)
    }
  })

  it('writes hours in the report language, with a no-break space before the unit', () => {
    expect(formatReportHours(2773, 'fr')).toBe('2\u202F773\u00A0h')
    expect(formatReportHours(2773, 'en')).toBe('2,773\u00A0h')
    expect(formatReportHours(2773.6, 'en')).toBe('2,774\u00A0h')
    expect(formatReportHours(0, 'en')).toBe('0\u00A0h')
  })

  it('writes a whole number in the report language', () => {
    expect(formatReportNumber(8247, 'fr')).toBe('8\u202F247')
    expect(formatReportNumber(8247, 'en')).toBe('8,247')
    expect(formatReportNumber(187, 'de')).toBe('187')
  })

  it('takes the total hours of the API, else the reading (#118)', () => {
    expect(reportHours(2, 1436)).toBe(1436)
    expect(reportHours(1492, undefined)).toBe(1492)
    expect(reportHours(undefined, undefined)).toBeUndefined()
    expect(reportHours(null, undefined)).toBeUndefined()
  })

  it('prints total hours, and one line per replacement, once the equipment has one (#118)', () => {
    const replacement = (id: number, date: string, hoursAt: number, meterStart: number, hoursTotal: number) =>
      ({ id, equipmentId: equipment.id, date, exceptionalLabel: 'Hour-meter replaced', hoursAt, meterStart, hoursTotal }) as InterventionRow
    const task = { id: 1, name: 'Oil change', kind: 'interval' } as TaskRow
    const interventions = [
      replacement(8, '2016-02-01', 50, 0, 1484),
      { id: 9, taskId: 1, date: '2014-05-27', hoursAt: 2, hoursTotal: 1436 } as InterventionRow,
      replacement(7, '2014-05-27', 1434, 0, 1434),
    ]
    const prefs = { lang: 'en' as const, title: null, subtitle: '', order: [1], selected: [1], days: ['2014-05-27'], comments: false }
    const input = { equipment: { ...equipment, tracksHours: true, hours: 1491, hoursTotal: 2975 }, tasks: [task], interventions, prefs, today: '2026-12-23' }
    const doc = buildReport(input)

    expect(doc.meta).toContain('Hour-meter 1,491\u00A0h · total 2,975\u00A0h')
    expect(doc.replacements).toEqual([
      'Hour-meter replaced on May 27, 2014 (1,434\u00A0h → 0\u00A0h)',
      'Hour-meter replaced on Feb 1, 2016 (50\u00A0h → 0\u00A0h)',
    ])
    expect(doc.columns.find(c => c.key === 'hours')?.label).toBe('Total hours')
    expect(doc.rows[0].hours.text).toBe('1,436\u00A0h')
    expect(doc.history?.lines[0].hours).toBe('1,436\u00A0h')
    expect(doc.note).toContain('Total hours:')

    const without = buildReport({ ...input, interventions: [interventions[1]] })
    expect(without.replacements).toEqual([])
    expect(without.meta).not.toContain('total')
    expect(without.columns.find(c => c.key === 'hours')?.label).toBe('Hour-meter')
  })
})

// ── The document ──

const today = '2026-12-09'

type Build = Omit<Partial<Parameters<typeof buildReport>[0]>, 'prefs'> & { prefs?: Partial<ReportPrefs> }

/** The document of `tasks`, all selected in the given order, unless `build` says otherwise. */
function documentOf(tasks: TaskRow[], build: Build = {}) {
  const prefs: ReportPrefs = {
    lang: 'en',
    title: null,
    subtitle: '',
    order: tasks.map(t => t.id!),
    selected: tasks.map(t => t.id!),
    days: [],
    comments: false,
    ...build.prefs,
  }
  return buildReport({ equipment, tasks, interventions: [], today, ...build, prefs })
}

/** The Overdue cell, line 1, of a single task. */
function overdueOf(t: TaskRow, build: Build = {}) {
  const row = documentOf([t], build).rows[0]
  return { text: row.overdue.text, bold: row.overdue.bold }
}

describe('the header', () => {
  it('has the icon and name as the title, no subtitle, and the hour-meter and the day in the meta line', () => {
    const doc = documentOf([overdueTask])

    expect(doc.title).toBe('🔧 Main Engine')
    expect(doc.subtitle).toBeNull()
    expect(doc.meta).toBe('Hour-meter 1,492\u00A0h · As of Dec 9, 2026')
    expect(doc.lang).toBe('en')
  })

  it('uses the default title when the title is empty, and the title and subtitle when set, trimmed', () => {
    expect(documentOf([], { prefs: { title: '   ' } }).title).toBe('🔧 Main Engine')
    const doc = documentOf([], { prefs: { title: ' Yard quote ', subtitle: ' Sea Star, no. 42 ' } })

    expect(doc.title).toBe('Yard quote')
    expect(doc.subtitle).toBe('Sea Star, no. 42')
  })

  it('uses the default icon when the equipment has none', () => {
    const doc = documentOf([], { equipment: { ...equipment, icon: undefined } })

    expect(doc.title).toMatch(/^\S+ Main Engine$/u)
  })

  it('leaves out the hour-meter when the equipment does not track hours or has no reading', () => {
    expect(documentOf([], { equipment: { ...equipment, tracksHours: false } }).meta).toBe('As of Dec 9, 2026')
    expect(documentOf([], { equipment: { ...equipment, hours: undefined } }).meta).toBe('As of Dec 9, 2026')
    expect(documentOf([], { equipment: { ...equipment, hours: 0 } }).meta).toBe('Hour-meter 0\u00A0h · As of Dec 9, 2026')
  })

  it('says when the equipment is decommissioned', () => {
    const doc = documentOf([], { equipment: decommissioned })

    expect(doc.meta).toBe('Hour-meter 1,492\u00A0h · Decommissioned on Jan 10, 2026 · As of Dec 9, 2026')
  })

  it('follows the report language', () => {
    const doc = documentOf([], { prefs: { lang: 'fr' } })

    expect(doc.meta).toBe('Compteur 1\u202F492\u00A0h · État au 9 déc. 2025'.replace('2025', '2026'))
    expect(doc.lang).toBe('fr')
  })
})

describe('the Work to do table', () => {
  it('has the selected tasks, in the chosen order, numbered from 1', () => {
    const doc = documentOf([overdueTask, dueSoonTask, okTask], {
      prefs: { order: [3, 1, 2], selected: [1, 3] },
    })

    expect(doc.rows.map(r => [r.number, r.task])).toEqual([[1, 'Anodes'], [2, 'Oil change']])
    expect(doc.empty).toBeNull()
  })

  it('says so when no task is selected, with no table and no note', () => {
    const doc = documentOf([overdueTask], { prefs: { selected: [] } })

    expect(doc.rows).toEqual([])
    expect(doc.empty).toBe('No task selected.')
    expect(doc.note).toBeNull()
  })

  it('has the headings and the columns of the spec', () => {
    const doc = documentOf([overdueTask], { prefs: { lang: 'fr' } })

    expect(doc.heading).toBe('Travaux à effectuer')
    expect(doc.columns).toEqual([
      { key: 'number', label: 'N°' },
      { key: 'task', label: 'Tâche' },
      { key: 'overdue', label: 'Retard', sub: 'et dernière date connue' },
      { key: 'hours', label: 'Compteur', sub: 'à la dernière intervention' },
      { key: 'doneBy', label: 'Travaux faits par' },
      { key: 'location', label: 'Lieu', sub: 'de la dernière intervention' },
    ])
  })

  describe('the last intervention', () => {
    const logged = [interventionOn(1, 1, '2025-05-26', { hoursAt: 2773, performedBy: ' Yard ', location: ' Marina X ' })]

    it('gives the hour-meter, who and where, and its date under the delay', () => {
      const row = documentOf([overdueTask], { interventions: logged }).rows[0]

      expect(row.hours).toEqual({ text: '2,773\u00A0h', unknown: false })
      expect(row.doneBy).toEqual({ text: 'Yard', unknown: false })
      expect(row.location).toEqual({ text: 'Marina X', unknown: false })
      expect(row.lastDate).toBe('May 26, 2025')
    })

    it('reads unknown for what is missing, empty or blank, and "never logged" without intervention', () => {
      const blank = [interventionOn(1, 1, '2025-05-26', { performedBy: '   ', location: '' })]

      const row = documentOf([overdueTask], { interventions: blank }).rows[0]
      expect(row.hours).toEqual({ text: 'unknown', unknown: true })
      expect(row.doneBy).toEqual({ text: 'unknown', unknown: true })
      expect(row.location).toEqual({ text: 'unknown', unknown: true })
      expect(row.lastDate).toBe('May 26, 2025')

      const never = documentOf([overdueTask]).rows[0]
      expect(never.lastDate).toBe('never logged')
      expect(never.doneBy.unknown).toBe(true)
    })

    it('is the latest intervention of the task, not of another task', () => {
      const interventions = [
        interventionOn(1, 1, '2025-05-26', { performedBy: 'Old' }),
        interventionOn(2, 1, '2025-08-01', { performedBy: 'New' }),
        interventionOn(3, 2, '2025-09-01', { performedBy: 'Other task' }),
      ]

      expect(documentOf([overdueTask], { interventions }).rows[0].doneBy.text).toBe('New')
    })
  })

  describe('the Hour-meter column', () => {
    const noMeter = { ...equipment, tracksHours: false, hours: undefined }

    it('is dropped for an equipment without an hour-meter when no printed row has a reading', () => {
      const doc = documentOf([overdueTask], { equipment: noMeter })

      expect(doc.columns.map(c => c.key)).toEqual(['number', 'task', 'overdue', 'doneBy', 'location'])
    })

    it('stays when a printed row has a reading, or the equipment tracks hours', () => {
      const withReading = documentOf([overdueTask], { equipment: noMeter, interventions: [interventionOn(1, 1, '2025-05-26', { hoursAt: 10 })] })
      expect(withReading.columns.map(c => c.key)).toContain('hours')

      expect(documentOf([overdueTask]).columns.map(c => c.key)).toContain('hours')
    })

    it('ignores a reading on a task that is not printed', () => {
      const doc = documentOf([overdueTask, dueSoonTask], {
        equipment: noMeter,
        prefs: { selected: [1] },
        interventions: [interventionOn(1, 2, '2025-05-26', { hoursAt: 10 })],
      })

      expect(doc.columns.map(c => c.key)).not.toContain('hours')
    })
  })

  describe('the note', () => {
    const noteOverdue = 'Overdue: days (or hours) past the task\'s due date.'
    const noteHours = 'Hour-meter: reading at the task\'s last intervention.'
    const noteUnknown = 'Date unknown: no intervention logged for the task.'
    const noteLocation = 'Location: where the last intervention was done.'

    it('explains only what the document shows: a task never logged has no timing to explain', () => {
      const doc = documentOf([overdueTask])

      expect(doc.note).toBe([noteHours, noteUnknown, noteLocation].join(' '))
    })

    it('prints every note when one row shows a timing and another an unknown', () => {
      const late = task(1, 'Oil change', { dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -187 })
      const filled = [interventionOn(1, 1, '2025-05-26', { hoursAt: 2773, performedBy: 'Yard', location: 'Marina X' })]

      const doc = documentOf([late, okTask], { interventions: filled })

      expect(doc.note).toBe([noteOverdue, noteHours, noteUnknown, noteLocation].join(' '))
    })

    it('counts an italic unknown of the last intervention, with no Date unknown in sight', () => {
      const late = task(1, 'Oil change', { dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -187 })
      const noWho = [interventionOn(1, 1, '2025-05-26', { hoursAt: 2773, location: 'Marina X' })]

      const doc = documentOf([late], { interventions: noWho })

      expect(doc.rows[0].doneBy.unknown).toBe(true)
      expect(doc.note).toBe([noteOverdue, noteHours, noteUnknown, noteLocation].join(' '))
    })

    it('counts an italic unknown alone in the Hour-meter or the Location cell, and none when all are known', () => {
      const timing = task(1, 'Oil change', { dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -187 })
      // A logged, late task: no Date unknown, so an italic unknown is all that can turn the unknown note on.
      const cells = [
        {
          what: 'the reading missing',
          fields: { performedBy: 'Yard', location: 'Marina X' },
          unknown: [true, false, false],
          note: [noteOverdue, noteHours, noteUnknown, noteLocation].join(' '),
        },
        {
          what: 'the location missing',
          fields: { hoursAt: 2773, performedBy: 'Yard' },
          unknown: [false, false, true],
          note: [noteOverdue, noteHours, noteUnknown, noteLocation].join(' '),
        },
        {
          what: 'nothing missing',
          fields: { hoursAt: 2773, performedBy: 'Yard', location: 'Marina X' },
          unknown: [false, false, false],
          note: [noteOverdue, noteHours, noteLocation].join(' '),
        },
      ]
      for (const { what, fields, unknown, note } of cells) {
        const doc = documentOf([timing], { interventions: [interventionOn(1, 1, '2025-05-26', fields)] })
        const row = doc.rows[0]

        expect([row.hours.unknown, row.doneBy.unknown, row.location.unknown], what).toEqual(unknown)
        expect(doc.note, what).toBe(note)
      }
    })

    it('prints neither the Overdue nor the unknown note when the document shows neither', () => {
      const filled = [interventionOn(1, 1, '2025-05-26', { hoursAt: 2773, performedBy: 'Yard', location: 'Marina X' })]

      const doc = documentOf([overdueTask], { equipment: decommissioned, interventions: filled })

      expect(doc.note).toBe([noteHours, noteLocation].join(' '))
    })

    it('keeps the hour-meter note to the printed column, and does not count the unknown it hides', () => {
      const soon = task(1, 'Oil', { dueStatus: 'due_soon', dueTrigger: 'months', dueInDays: 12 })
      const filled = [interventionOn(1, 1, '2025-05-26', { performedBy: 'Yard', location: 'Marina X' })]
      const noMeter = { ...equipment, tracksHours: false, hours: undefined }

      const doc = documentOf([soon], { equipment: noMeter, interventions: filled })

      expect(doc.columns.map(c => c.key)).not.toContain('hours')
      expect(doc.note).toBe([noteOverdue, noteLocation].join(' '))
    })

    it('explains every timing value the Overdue cell can show', () => {
      const filled = [interventionOn(1, 1, '2025-05-26', { hoursAt: 2773, performedBy: 'Yard', location: 'Marina X' })]
      const timings: [ReportKey, Partial<TaskRow>][] = [
        ['daysLate', { dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -187 }],
        ['hoursLate', { dueStatus: 'overdue', dueTrigger: 'hours', hoursInterval: 100, dueInHours: -31.6 }],
        ['dueToday', { dueStatus: 'due_soon', dueTrigger: 'months', dueInDays: 0 }],
        ['dueNow', { dueStatus: 'due_soon', dueTrigger: 'hours', hoursInterval: 100, dueInHours: -0.4 }],
        ['dueInDays', { dueStatus: 'due_soon', dueTrigger: 'months', dueInDays: 12 }],
        ['dueInHours', { dueStatus: 'due_soon', dueTrigger: 'hours', hoursInterval: 100, dueInHours: 8 }],
      ]
      for (const [key, extra] of timings) {
        const doc = documentOf([task(1, 'Oil change', extra)], { interventions: filled })

        expect(doc.rows[0].overdue.key, key).toBe(key)
        expect(doc.note, key).toBe([noteOverdue, noteHours, noteLocation].join(' '))
      }
    })
  })
})

describe('the Overdue cell', () => {
  const neverLogged = task(1, 'Oil change', { kind: 'interval', monthsInterval: 12, dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -8247 })
  const logged = [interventionOn(1, 1, '2025-05-26')]

  it('reads Date unknown, not a number of days, for an interval task never logged', () => {
    expect(overdueOf(neverLogged, { equipment: { ...equipment, commissionedAt: '2004-01-01' } })).toEqual({ text: 'Date unknown', bold: true })
    expect(overdueOf(task(1, 'Oil', { hoursInterval: 100, dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -400 }))).toEqual({ text: 'Date unknown', bold: true })
  })

  it('reads Date unknown for an interval task never logged even when it is not due', () => {
    expect(overdueOf(task(1, 'Oil', { dueStatus: 'ok', dueTrigger: 'months', dueInDays: 120 }))).toEqual({ text: 'Date unknown', bold: true })
  })

  it('counts the days late of a task driven by months, in English and French', () => {
    const late = task(1, 'Oil change', { dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -187 })

    expect(overdueOf(late, { interventions: logged })).toEqual({ text: '187\u00A0d', bold: true })
    expect(overdueOf(late, { interventions: logged, prefs: { lang: 'fr' } })).toEqual({ text: '187\u00A0j', bold: true })
  })

  it('reads today for a task due today, in days from now for one that is ahead, neither in bold', () => {
    const base = { dueStatus: 'due_soon', dueTrigger: 'months' } as const

    expect(overdueOf(task(1, 'Oil', { ...base, dueInDays: 0 }), { interventions: logged })).toEqual({ text: 'today', bold: false })
    expect(overdueOf(task(1, 'Oil', { ...base, dueInDays: 12 }), { interventions: logged })).toEqual({ text: 'in 12\u00A0d', bold: false })
  })

  it('counts the hours late of a task driven by hours, rounded', () => {
    const base = { hoursInterval: 100, dueStatus: 'overdue', dueTrigger: 'hours' } as const

    expect(overdueOf(task(1, 'Oil', { ...base, dueInHours: -31.6 }), { interventions: logged })).toEqual({ text: '32\u00A0h', bold: true })
  })

  it('reads now when the hours round to 0, and in hours from now when they are ahead', () => {
    const base = { hoursInterval: 100, dueStatus: 'due_soon', dueTrigger: 'hours' } as const

    expect(overdueOf(task(1, 'Oil', { ...base, dueInHours: -0.4 }), { interventions: logged })).toEqual({ text: 'now', bold: false })
    expect(overdueOf(task(1, 'Oil', { ...base, dueInHours: 0.4 }), { interventions: logged })).toEqual({ text: 'now', bold: false })
    expect(overdueOf(task(1, 'Oil', { ...base, dueInHours: 8 }), { interventions: logged })).toEqual({ text: 'in 8\u00A0h', bold: false })
  })

  // Issue #103: an unknown is never printed as late, nor as "incomplete".
  it('says the reading is unknown, in each language, and explains it', () => {
    const t = task(1, 'Oil', { hoursInterval: 100, dueStatus: 'incomplete', dueTrigger: 'hours', missing: ['hours_reading'], dueInDays: 78 })
    const logged = [interventionOn(1, 1, '2025-05-26', { hoursAt: 2773, performedBy: 'Yard', location: 'Marina X' })]
    const expected = { en: 'Reading unknown', fr: 'Relevé inconnu', es: 'Lectura desconocida', de: 'Stand unbekannt' }
    for (const lang of ['en', 'fr', 'es', 'de'] as const) {
      const doc = documentOf([t], { interventions: logged, prefs: { lang } })
      expect(doc.rows[0].overdue).toMatchObject({ text: expected[lang], bold: true })
      expect(doc.note).toBe([reportText(lang, 'noteHours'), reportText(lang, 'noteReading'), reportText(lang, 'noteLocation')].join(' '))
    }
  })

  it('counts the days of an expiry task, and says when it has no expiry date', () => {
    const expiry = (extra: Partial<TaskRow>) => task(1, 'CO2 cartridge', { kind: 'expiry', monthsInterval: undefined, dueTrigger: 'expiry', ...extra })

    expect(overdueOf(expiry({ dueStatus: 'overdue', dueInDays: -3 }))).toEqual({ text: '3\u00A0d', bold: true })
    expect(overdueOf(expiry({ dueStatus: 'due_soon', dueInDays: 20 }))).toEqual({ text: 'in 20\u00A0d', bold: false })
    expect(overdueOf(expiry({ dueStatus: 'incomplete', missing: ['expiry_date'] }))).toEqual({ text: 'no expiry date', bold: true })
    expect(overdueOf(expiry({ dueStatus: 'incomplete', missing: ['expiry_date'] }), { prefs: { lang: 'fr' } })).toEqual({ text: 'pas de date d\'expiration', bold: true })
  })

  it('reads a dash when no rule applies', () => {
    expect(overdueOf(task(1, 'Oil', { dueStatus: 'ok' }), { interventions: logged })).toEqual({ text: '—', bold: false })
  })

  it('reads a dash for every task of a decommissioned equipment, even one never logged', () => {
    expect(overdueOf(neverLogged, { equipment: decommissioned })).toEqual({ text: '—', bold: false })
    expect(overdueOf(task(1, 'Oil', { dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -3 }), { equipment: decommissioned, interventions: logged })).toEqual({ text: '—', bold: false })
  })
})

describe('interventionDays', () => {
  const tasks = [overdueTask, dueSoonTask]

  it('lists the days of the interventions, newest first, with their count and labels', () => {
    const interventions = [
      interventionOn(1, 1, '2025-03-01'),
      interventionOn(2, 2, '2025-08-01'),
      interventionOn(3, 1, '2025-08-01'),
      { id: 4, taskId: null, equipmentId: 7, date: '2025-05-01', exceptionalLabel: 'Refit' } as InterventionRow,
    ]

    expect(interventionDays(interventions, tasks)).toEqual([
      { date: '2025-08-01', count: 2, labels: 'Impeller, Oil change' },
      { date: '2025-05-01', count: 1, labels: 'Refit' },
      { date: '2025-03-01', count: 1, labels: 'Oil change' },
    ])
  })

  it('shortens long labels with …, and skips an intervention with no date', () => {
    const long = task(5, 'A'.repeat(100))
    const days = interventionDays([interventionOn(1, 5, '2025-03-01'), { id: 2, taskId: 1 } as InterventionRow], [long, overdueTask])

    expect(days).toHaveLength(1)
    expect(days[0].labels.endsWith('…')).toBe(true)
    expect(days[0].labels.length).toBeLessThanOrEqual(80)
  })
})

describe('Last interventions', () => {
  const tasks = [overdueTask, dueSoonTask]
  const history = (extra: Partial<ReportPrefs>, interventions: InterventionRow[]) =>
    documentOf(tasks, { interventions, prefs: { days: ['2025-08-01', '2025-03-01'], ...extra } })

  it('is absent when no day is ticked, and Work to do stays on the first page', () => {
    const doc = documentOf(tasks, { interventions: [interventionOn(1, 1, '2025-08-01')] })

    expect(doc.history).toBeNull()
    expect(doc.workStartsNewPage).toBe(false)
  })

  it('starts Work to do on a new page when a day is ticked', () => {
    const doc = history({ days: ['2025-08-01'] }, [interventionOn(1, 1, '2025-08-01')])

    expect(doc.history?.heading).toBe('Last interventions')
    expect(doc.workStartsNewPage).toBe(true)
  })

  it('ignores a ticked day that has no intervention', () => {
    const doc = history({ days: ['2020-01-01'] }, [interventionOn(1, 1, '2025-08-01')])

    expect(doc.history).toBeNull()
    expect(doc.workStartsNewPage).toBe(false)
  })

  it('makes one line of two interventions on a day, with the highest hours and both labels', () => {
    const doc = history({ days: ['2025-08-01'] }, [
      interventionOn(1, 1, '2025-08-01', { hoursAt: 1400 }),
      interventionOn(2, 2, '2025-08-01', { hoursAt: 1450 }),
      interventionOn(3, 1, '2025-08-01'),
    ])

    expect(doc.history?.lines).toEqual([{
      date: 'Aug 1, 2025',
      hours: '1,450\u00A0h',
      labels: 'Oil change, Impeller',
      details: '',
      comments: [],
    }])
  })

  it('lists the labels in the order they were logged, once each, exceptional ones included', () => {
    const doc = history({ days: ['2025-08-01'] }, [
      interventionOn(5, 2, '2025-08-01'),
      { id: 2, taskId: null, equipmentId: 7, date: '2025-08-01', exceptionalLabel: 'Refit' } as InterventionRow,
      interventionOn(9, 2, '2025-08-01'),
      interventionOn(3, 1, '2025-08-01'),
    ])

    expect(doc.history?.lines[0].labels).toBe('Refit, Oil change, Impeller')
  })

  it('has no hours when no intervention of the day has a reading', () => {
    const doc = history({ days: ['2025-08-01'] }, [interventionOn(1, 1, '2025-08-01')])

    expect(doc.history?.lines[0].hours).toBe('')
  })

  it('adds the distinct locations, then the distinct people, after a dash, empty values left out', () => {
    const doc = history({ days: ['2025-08-01'] }, [
      interventionOn(1, 1, '2025-08-01', { location: ' Marina X ', performedBy: 'Yard' }),
      interventionOn(2, 2, '2025-08-01', { location: 'Marina X', performedBy: 'Self' }),
      interventionOn(3, 2, '2025-08-01', { location: '  ', performedBy: 'Yard' }),
    ])

    expect(doc.history?.lines[0].details).toBe(' — Marina X · Yard · Self')
  })

  it('lists the days oldest first', () => {
    const doc = history({}, [interventionOn(1, 1, '2025-08-01'), interventionOn(2, 1, '2025-03-01')])

    expect(doc.history?.lines.map(l => l.date)).toEqual(['Mar 1, 2025', 'Aug 1, 2025'])
  })

  describe('the comments', () => {
    const interventions = [
      interventionOn(1, 1, '2025-08-01', { comments: 'Invoice 450 EUR\nsecond line' }),
      interventionOn(2, 2, '2025-08-01', { comments: '   ' }),
      interventionOn(3, 2, '2025-08-01'),
    ]

    it('are left out unless switched on', () => {
      expect(history({ days: ['2025-08-01'] }, interventions).history?.lines[0].comments).toEqual([])
    })

    it('are one line per intervention that has one, as label: comment, line breaks kept', () => {
      const doc = history({ days: ['2025-08-01'], comments: true }, interventions)

      expect(doc.history?.lines[0].comments).toEqual([{ id: 1, text: 'Oil change: Invoice 450 EUR\nsecond line' }])
    })

    it('put a no-break space before the colon in French', () => {
      const doc = history({ days: ['2025-08-01'], comments: true, lang: 'fr' }, interventions)

      expect(doc.history?.lines[0].comments).toEqual([{ id: 1, text: 'Oil change\u00A0: Invoice 450 EUR\nsecond line' }])
    })
  })
})

describe('reportSelectionText', () => {
  it('counts the selected tasks out of all of them', () => {
    expect(reportSelectionText(3, 20)).toBe('3 of 20 tasks selected')
    expect(reportSelectionText(0, 3)).toBe('0 of 3 tasks selected')
    expect(reportSelectionText(1, 1)).toBe('1 of 1 tasks selected')
    expect(reportSelectionText(0, 1)).toBe('0 of 1 tasks selected')
  })
})

describe('reportShortcutDisabled', () => {
  it('disables Overdue and Due soon when they would select no task', () => {
    const nothingDueSoon = [overdueTask, okTask]
    const nothingOverdue = [dueSoonTask, okTask]

    expect(reportShortcutDisabled('due_soon', nothingDueSoon, false)).toBe(true)
    expect(reportShortcutDisabled('overdue', nothingDueSoon, false)).toBe(false)
    expect(reportShortcutDisabled('overdue', nothingOverdue, false)).toBe(true)
    expect(reportShortcutDisabled('due_soon', nothingOverdue, false)).toBe(false)
  })

  it('disables Incomplete the same way (#103)', () => {
    const unknown = task(9, 'Cartridge', { dueStatus: 'incomplete' })
    expect(reportShortcutDisabled('incomplete', [overdueTask, okTask], false)).toBe(true)
    expect(reportShortcutDisabled('incomplete', [unknown], false)).toBe(false)
    expect(reportShortcutDisabled('incomplete', [unknown], true)).toBe(true)
  })

  it('keeps All and None enabled whatever the list holds', () => {
    for (const shortcut of ['all', 'none'] as const) {
      expect(reportShortcutDisabled(shortcut, [], false)).toBe(false)
      expect(reportShortcutDisabled(shortcut, [overdueTask], false)).toBe(false)
    }
  })

  it('keeps the decommissioned rule, with due tasks in the list or not', () => {
    expect(reportShortcutDisabled('overdue', [overdueTask, dueSoonTask], true)).toBe(true)
    expect(reportShortcutDisabled('due_soon', [overdueTask, dueSoonTask], true)).toBe(true)
    expect(reportShortcutDisabled('overdue', [], true)).toBe(true)
    expect(reportShortcutDisabled('all', [overdueTask], true)).toBe(false)
    expect(reportShortcutDisabled('none', [overdueTask], true)).toBe(false)
  })
})

describe('interventionCountText', () => {
  it('counts the interventions of a day, in the singular for one', () => {
    expect(interventionCountText(1)).toBe('1 intervention')
    expect(interventionCountText(18)).toBe('18 interventions')
  })
})

describe('the report page texts resolve when called, so a language change changes them', () => {
  const FR = {
    'Equipment not found.': 'Équipement introuvable.',
    'Failed to load the report': 'Impossible de charger le rapport',
    '{total, plural, one {{selectedAmount} of {totalAmount} tasks selected} other {{selectedAmount} of {totalAmount} tasks selected}}':
      '{total, plural, one {{selectedAmount} sur {totalAmount} tâche sélectionnée} other {{selectedAmount} sur {totalAmount} tâches sélectionnées}}',
    '{count, plural, one {{amount} intervention} other {{amount} interventions}}':
      '{count, plural, one {intervention : {amount}} other {interventions : {amount}}}',
  }

  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: FR })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('resolves the load error in the language in use', () => {
    expect(reportLoadError({ response: new Response('', { status: 404 }) })).toBe('Équipement introuvable.')
    expect(reportLoadError(new Error('network'))).toBe('Impossible de charger le rapport')
  })

  it('resolves the selection count as one message with its plural forms and formatted numbers', () => {
    expect(reportSelectionText(3, 20)).toBe('3 sur 20 tâches sélectionnées')
    expect(reportSelectionText(1, 1)).toBe('1 sur 1 tâche sélectionnée')
  })

  it('resolves the intervention count with its plural forms and the formatted count', () => {
    expect(interventionCountText(1)).toBe('intervention : 1')
    expect(interventionCountText(18)).toBe('interventions : 18')
  })
})

describe("the document's formats, whatever the app's language and region", () => {
  const catalogs = { en, fr, es }

  function useApp(locale: string) {
    const [language, region] = locale.split('-') as [keyof typeof catalogs, string]
    const saved = fakeStorage({ 'openmaintenance:locale:language': language, 'openmaintenance:locale:region': region })
    vi.stubGlobal('localStorage', saved)
    i18n.loadAndActivate({ locale, messages: catalogs[language] })
  }

  afterEach(() => {
    vi.unstubAllGlobals()
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  const oilChange = task(1, 'Oil change', { dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -1234 })
  const impeller = task(2, 'Impeller', { dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -1500 })
  const interventions: InterventionRow[] = [
    { id: 1, equipmentId: 7, date: '2014-05-27', exceptionalLabel: 'Hour-meter replaced', hoursAt: 10000, meterStart: 0, hoursTotal: 10000 },
    interventionOn(2, 1, '2025-05-26', { equipmentId: 7, hoursAt: 2000, hoursTotal: 12000 }),
    interventionOn(3, 2, '2025-05-26', { equipmentId: 7 }),
  ]

  function printed(lang: ReportPrefs['lang']) {
    const doc = documentOf([oilChange, impeller], {
      equipment: { ...equipment, hours: 2773, hoursTotal: 12773 },
      interventions,
      prefs: { lang, days: ['2025-05-26'] },
    })
    return {
      meta: doc.meta,
      replacements: doc.replacements,
      history: doc.history?.lines.map(line => [line.date, line.hours]),
      rows: doc.rows.map(row => [row.overdue.text, row.lastDate, row.hours.text]),
    }
  }

  it.each(['en-US', 'en-GB', 'en-FR', 'fr-FR', 'fr-CA', 'fr-US', 'es-ES', 'es-MX'])("keeps the report language's dates and numbers with the app in %s", locale => {
    useApp(locale)

    expect(printed('en')).toEqual({
      meta: 'Hour-meter 2,773\u00a0h · total 12,773\u00a0h · As of Dec 9, 2026',
      replacements: ['Hour-meter replaced on May 27, 2014 (10,000\u00a0h → 0\u00a0h)'],
      history: [['May 26, 2025', '12,000\u00a0h']],
      rows: [['1,234\u00a0d', 'May 26, 2025', '12,000\u00a0h'], ['1,500\u00a0h', 'May 26, 2025', 'unknown']],
    })
    expect(printed('fr')).toEqual({
      meta: 'Compteur 2\u202f773\u00a0h · total 12\u202f773\u00a0h · État au 9 déc. 2026',
      replacements: ['Compteur remplacé le 27 mai 2014 (10\u202f000\u00a0h → 0\u00a0h)'],
      history: [['26 mai 2025', '12\u202f000\u00a0h']],
      rows: [['1\u202f234\u00a0j', '26 mai 2025', '12\u202f000\u00a0h'], ['1\u202f500\u00a0h', '26 mai 2025', 'inconnu']],
    })
    expect(printed('de')).toEqual({
      meta: 'Betriebsstunden 2.773\u00a0h · gesamt 12.773\u00a0h · Stand: 9. Dez. 2026',
      replacements: ['Stundenzähler ersetzt am 27. Mai 2014 (10.000\u00a0h → 0\u00a0h)'],
      history: [['26. Mai 2025', '12.000\u00a0h']],
      rows: [['1.234\u00a0T', '26. Mai 2025', '12.000\u00a0h'], ['1.500\u00a0h', '26. Mai 2025', 'unbekannt']],
    })
  })
})
