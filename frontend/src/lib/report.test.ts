import { describe, expect, it } from 'vitest'
import {
  clearReportPrefs,
  defaultReportPrefs,
  formatReportDate,
  formatReportHours,
  formatReportNumber,
  moveTask,
  moveTaskBefore,
  readReportPrefs,
  reconcileReportPrefs,
  reportHours,
  reportLangOf,
  sortedOrder,
  writeReportPrefs,
} from '@/lib/report'
import type { ReportPrefs } from '@/lib/report'
import type { PrefsStorage } from '@/lib/browserStorage'
import type { EquipmentRow, InterventionRow, TaskRow } from '@/lib/rows'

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
    const prefs = defaultReportPrefs(equipment, sortedTasks, 'fr-FR')

    expect(prefs.selected).toEqual([1, 2])
    expect(prefs.order).toEqual([1, 2, 4, 3])
  })

  it('takes the language from the browser, and starts with the default title, no subtitle, no day, no comments', () => {
    expect(defaultReportPrefs(equipment, sortedTasks, 'de-AT')).toEqual({
      lang: 'de',
      title: null,
      subtitle: '',
      order: [1, 2, 4, 3],
      selected: [1, 2],
      days: [],
      comments: false,
    })
  })

  it('selects every task of a decommissioned equipment, in name order', () => {
    const tasks = [task(3, 'Zinc'), task(1, 'Oil change'), task(2, 'Belt')]

    const prefs = defaultReportPrefs(decommissioned, tasks, 'en')

    expect(prefs.order).toEqual([2, 1, 3])
    expect(prefs.selected).toEqual([2, 1, 3])
  })
})

describe('reconcileReportPrefs', () => {
  const defaults = defaultReportPrefs(equipment, sortedTasks, 'en')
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
  const defaults = defaultReportPrefs(equipment, sortedTasks, 'en')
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

describe('moveTask', () => {
  it('moves a task one place up or down', () => {
    expect(moveTask([1, 2, 3], 2, -1)).toEqual([2, 1, 3])
    expect(moveTask([1, 2, 3], 2, 1)).toEqual([1, 3, 2])
  })

  it('does nothing at the ends', () => {
    expect(moveTask([1, 2, 3], 1, -1)).toEqual([1, 2, 3])
    expect(moveTask([1, 2, 3], 3, 1)).toEqual([1, 2, 3])
  })

  it('does nothing for an id that is not in the list, and leaves the list given unchanged', () => {
    const order = [1, 2, 3]

    expect(moveTask(order, 9, 1)).toEqual([1, 2, 3])
    moveTask(order, 1, 1)
    expect(order).toEqual([1, 2, 3])
  })
})

describe('moveTaskBefore', () => {
  it('inserts a task before another', () => {
    expect(moveTaskBefore([1, 2, 3, 4], 4, 2)).toEqual([1, 4, 2, 3])
    expect(moveTaskBefore([1, 2, 3, 4], 1, 3)).toEqual([2, 1, 3, 4])
  })

  it('moves a task to the end with null', () => {
    expect(moveTaskBefore([1, 2, 3], 1, null)).toEqual([2, 3, 1])
  })

  it('does nothing when the task is dropped on itself or on its next one, or is unknown', () => {
    expect(moveTaskBefore([1, 2, 3], 2, 2)).toEqual([1, 2, 3])
    expect(moveTaskBefore([1, 2, 3], 2, 3)).toEqual([1, 2, 3])
    expect(moveTaskBefore([1, 2, 3], 3, null)).toEqual([1, 2, 3])
    expect(moveTaskBefore([1, 2, 3], 9, 1)).toEqual([1, 2, 3])
    expect(moveTaskBefore([1, 2, 3], 1, 9)).toEqual([1, 2, 3])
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

  it('reads the hours as they are stored, until total hours (#118)', () => {
    expect(reportHours(1492, equipment)).toBe(1492)
    expect(reportHours(undefined, equipment)).toBeUndefined()
    expect(reportHours(null, equipment)).toBeUndefined()
  })
})
