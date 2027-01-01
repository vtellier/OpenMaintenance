import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import type { EquipmentRow, TaskRow } from '@/lib/rows'
import {
  continueLabel, jobCount, logWorkEntry, logWorkHref, logWorkLoadError, logWorkSections, taskMatchesFilter,
} from '@/lib/logWorkStep1'

// The rules of Log work's step 1, choose the jobs (doc/gui/interventions.md,
// "Step 1: choose the jobs"): the tasks by section, the filter, the one-off
// repair, the count on the Continue button, and the three ways in. Pages only
// render them.

function task(fields: Partial<TaskRow> & { id: number, name: string }): TaskRow {
  return { equipmentId: 10, dueStatus: 'ok', ...fields } as TaskRow
}

function equipment(fields: Partial<EquipmentRow> & { id: number, name: string }): EquipmentRow {
  return { decommissionedAt: null, ...fields } as EquipmentRow
}

const engine = equipment({ id: 10, name: 'Main Engine' })
const winch = equipment({ id: 11, name: 'Port Winch' })
const oldDinghy = equipment({ id: 12, name: 'Old Dinghy', decommissionedAt: '2025-06-01' })

const names = (sections: ReturnType<typeof logWorkSections>) =>
  sections.map(s => [s.heading, s.tasks.map(t => t.name)])

describe('logWorkSections: the tasks by section', () => {
  it('puts overdue tasks in Overdue, set-aside ones in Can\'t do yet, the rest in Everything else', () => {
    const sections = logWorkSections([
      task({ id: 1, name: 'OK task', dueStatus: 'ok', urgency: 0.2 }),
      task({ id: 2, name: 'Late task', dueStatus: 'overdue', urgency: 1.5 }),
      task({ id: 3, name: 'Aside task', dueStatus: 'overdue', urgency: 2, setAside: { reason: 'part', since: '2026-12-20' } }),
      task({ id: 4, name: 'Soon task', dueStatus: 'due_soon', urgency: 0.9 }),
    ], [engine], '')
    expect(names(sections)).toEqual([
      ['Overdue', ['Late task']],
      ["Can't do yet", ['Aside task']],
      ['Everything else', ['Soon task', 'OK task']],
    ])
  })

  it('keeps the urgency order within a section', () => {
    const sections = logWorkSections([
      task({ id: 1, name: 'Least late', dueStatus: 'overdue', urgency: 1.01 }),
      task({ id: 2, name: 'Most late', dueStatus: 'overdue', urgency: 2.2 }),
    ], [engine], '')
    expect(names(sections)).toEqual([['Overdue', ['Most late', 'Least late']]])
  })

  it('holds the tasks of a decommissioned equipment in Out of service, in name order', () => {
    const sections = logWorkSections([
      task({ id: 1, equipmentId: 12, name: 'Zinc anodes', dueStatus: undefined }),
      task({ id: 2, equipmentId: 12, name: 'Hull check', dueStatus: undefined }),
      task({ id: 3, equipmentId: 10, name: 'Oil change', dueStatus: 'overdue', urgency: 1.5 }),
    ], [engine, oldDinghy], '')
    expect(names(sections)).toEqual([
      ['Overdue', ['Oil change']],
      ['Out of service', ['Hull check', 'Zinc anodes']],
    ])
  })

  it('leaves out the sections with no task, in the spec\'s order', () => {
    const sections = logWorkSections([
      task({ id: 1, name: 'OK task', dueStatus: 'ok' }),
      task({ id: 2, equipmentId: 12, name: 'Hull check', dueStatus: undefined }),
    ], [engine, oldDinghy], '')
    expect(sections.map(s => s.heading)).toEqual(['Everything else', 'Out of service'])
    expect(logWorkSections([], [engine], '')).toEqual([])
  })

  it('filters by task or equipment name, in every section, and never by status', () => {
    const tasks = [
      task({ id: 1, name: 'Oil change', dueStatus: 'overdue', urgency: 1.5 }),
      task({ id: 2, equipmentId: 11, name: 'Strip and grease', dueStatus: 'ok' }),
      task({ id: 3, equipmentId: 12, name: 'Hull check', dueStatus: undefined }),
    ]
    expect(names(logWorkSections(tasks, [engine, winch, oldDinghy], 'oil'))).toEqual([['Overdue', ['Oil change']]])
    expect(names(logWorkSections(tasks, [engine, winch, oldDinghy], 'winch'))).toEqual([['Everything else', ['Strip and grease']]])
    expect(names(logWorkSections(tasks, [engine, winch, oldDinghy], 'dinghy'))).toEqual([['Out of service', ['Hull check']]])
    expect(logWorkSections(tasks, [engine, winch, oldDinghy], 'nothing matches')).toEqual([])
  })
})

describe('taskMatchesFilter: the filter by task or equipment name', () => {
  it('matches everything when empty or blank', () => {
    expect(taskMatchesFilter({ name: 'Oil change' }, 'Main Engine', '')).toBe(true)
    expect(taskMatchesFilter({ name: 'Oil change' }, 'Main Engine', '   ')).toBe(true)
  })

  it('matches the task name or the equipment name, ignoring case', () => {
    expect(taskMatchesFilter({ name: 'Oil change' }, 'Main Engine', 'OIL')).toBe(true)
    expect(taskMatchesFilter({ name: 'Oil change' }, 'Main Engine', 'engine')).toBe(true)
    expect(taskMatchesFilter({ name: 'Oil change' }, 'Main Engine', 'winch')).toBe(false)
  })
})

describe('jobCount: the count on the Continue button', () => {
  const tasks = [task({ id: 1, name: 'A' }), task({ id: 2, name: 'B' })]

  it('is the ticked tasks, plus one when the one-off repair has a text', () => {
    expect(jobCount(new Set(), tasks, '')).toBe(0)
    expect(jobCount(new Set([1]), tasks, '')).toBe(1)
    expect(jobCount(new Set([1, 2]), tasks, '')).toBe(2)
    expect(jobCount(new Set(), tasks, 'Fixed the bilge pump')).toBe(1)
    expect(jobCount(new Set([1, 2]), tasks, 'Fixed the bilge pump')).toBe(3)
  })

  it('counts a one-off repair only when its text is not blank', () => {
    expect(jobCount(new Set(), tasks, '   ')).toBe(0)
  })

  it('counts only the ticked tasks the space has', () => {
    expect(jobCount(new Set([1, 99]), tasks, '')).toBe(1)
  })
})

describe('continueLabel: the button\'s text', () => {
  it('asks for a task at 0, and names the count of jobs otherwise', () => {
    expect(continueLabel(0)).toBe('Tick at least one task')
    expect(continueLabel(1)).toBe('Continue with 1 job')
    expect(continueLabel(3)).toBe('Continue with 3 jobs')
  })
})

describe('logWorkEntry: the three ways in, read from the address', () => {
  it('reads no task and no equipment from a plain address', () => {
    expect(logWorkEntry('')).toEqual({ taskId: null, equipmentId: null })
    expect(logWorkEntry('?')).toEqual({ taskId: null, equipmentId: null })
  })

  it('reads the task of a task page or a Home card, and the equipment of an equipment page', () => {
    expect(logWorkEntry('?task=12')).toEqual({ taskId: 12, equipmentId: null })
    expect(logWorkEntry('?equipment=4')).toEqual({ taskId: null, equipmentId: 4 })
  })

  it('ignores a value that is not a positive integer', () => {
    expect(logWorkEntry('?task=abc')).toEqual({ taskId: null, equipmentId: null })
    expect(logWorkEntry('?task=-3')).toEqual({ taskId: null, equipmentId: null })
    expect(logWorkEntry('?equipment=0')).toEqual({ taskId: null, equipmentId: null })
  })
})

describe('logWorkHref: the address of each way in', () => {
  it('is the plain Log work address for the navigation', () => {
    expect(logWorkHref('our-boat', { taskId: null, equipmentId: null })).toBe('/s/our-boat/log')
  })

  it('names the task of a task page and the equipment of an equipment page', () => {
    expect(logWorkHref('our-boat', { taskId: 12, equipmentId: null })).toBe('/s/our-boat/log?task=12')
    expect(logWorkHref('our-boat', { taskId: null, equipmentId: 4 })).toBe('/s/our-boat/log?equipment=4')
  })

  it('is read back by logWorkEntry', () => {
    const waysIn = [
      { taskId: 12, equipmentId: null },
      { taskId: null, equipmentId: 4 },
      { taskId: null, equipmentId: null },
    ]
    for (const wayIn of waysIn) {
      const href = logWorkHref('our-boat', wayIn)
      const query = href.includes('?') ? href.slice(href.indexOf('?')) : ''
      expect(logWorkEntry(query)).toEqual(wayIn)
    }
  })
})

describe('logWorkSections: the equipment an equipment page opens with', () => {
  it('keeps only that equipment\'s tasks, whatever their names', () => {
    // 'Main Engine' as a name filter would also match 'Main Engine Trailer'.
    const trailer = equipment({ id: 13, name: 'Main Engine Trailer' })
    const tasks = [
      task({ id: 1, equipmentId: 10, name: 'Oil change', dueStatus: 'overdue', urgency: 1.5 }),
      task({ id: 2, equipmentId: 13, name: 'Trailer lights', dueStatus: 'ok' }),
      task({ id: 3, equipmentId: 11, name: 'Strip and grease', dueStatus: 'ok' }),
    ]
    expect(names(logWorkSections(tasks, [engine, winch, trailer], '', 10))).toEqual([['Overdue', ['Oil change']]])
  })

  it('keeps the text filter working on top of the equipment', () => {
    const tasks = [
      task({ id: 1, equipmentId: 10, name: 'Oil change', dueStatus: 'overdue', urgency: 1.5 }),
      task({ id: 2, equipmentId: 10, name: 'Impeller', dueStatus: 'ok' }),
      task({ id: 3, equipmentId: 11, name: 'Impeller', dueStatus: 'ok' }),
    ]
    expect(names(logWorkSections(tasks, [engine, winch], 'impeller', 10))).toEqual([['Everything else', ['Impeller']]])
    expect(logWorkSections(tasks, [engine, winch], 'nothing matches', 10)).toEqual([])
  })

  it('keeps a decommissioned equipment\'s tasks in Out of service', () => {
    const tasks = [
      task({ id: 1, equipmentId: 12, name: 'Hull check', dueStatus: undefined }),
      task({ id: 2, equipmentId: 10, name: 'Oil change', dueStatus: 'overdue', urgency: 1.5 }),
    ]
    expect(names(logWorkSections(tasks, [engine, oldDinghy], '', 12))).toEqual([['Out of service', ['Hull check']]])
  })

  it('shows nothing when the equipment is not in the space', () => {
    expect(logWorkSections([task({ id: 1, name: 'Oil change' })], [engine], '', 99)).toEqual([])
  })
})

describe('the step 1 texts resolve when called, so a language change changes them', () => {
  const FR = {
    'Overdue': 'En retard',
    "Can't do yet": 'Pas encore faisable',
    'Everything else': 'Tout le reste',
    'Out of service': 'Hors service',
    'Could not load the tasks. Try again.': 'Impossible de charger les tâches. Réessayez.',
    '{count, plural, =0 {Tick at least one task} one {Continue with {amount} job} other {Continue with {amount} jobs}}':
      '{count, plural, =0 {Cochez au moins une tâche} one {Continuer avec {amount} job} other {Continuer avec {amount} jobs}}',
  }

  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: FR })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('resolves the section headings in the language in use', () => {
    const sections = logWorkSections([
      task({ id: 1, name: 'Late task', dueStatus: 'overdue', urgency: 1.5 }),
      task({ id: 2, name: 'Aside task', dueStatus: 'overdue', urgency: 2, setAside: { reason: 'part', since: '2026-12-20' } }),
      task({ id: 3, name: 'OK task', dueStatus: 'ok', urgency: 0.2 }),
      task({ id: 4, equipmentId: 12, name: 'Hull check', dueStatus: undefined }),
    ], [engine, oldDinghy], '')
    expect(sections.map(section => section.heading)).toEqual(['En retard', 'Pas encore faisable', 'Tout le reste', 'Hors service'])
  })

  it('resolves the Continue button text with its plural forms', () => {
    expect(continueLabel(0)).toBe('Cochez au moins une tâche')
    expect(continueLabel(1)).toBe('Continuer avec 1 job')
    expect(continueLabel(3)).toBe('Continuer avec 3 jobs')
  })

  it('resolves the load error in the language in use', () => {
    expect(logWorkLoadError()).toBe('Impossible de charger les tâches. Réessayez.')
  })
})
