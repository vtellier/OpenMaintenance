import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { ResponseError } from '@generated/api/runtime'
import type { Intervention } from '@generated/api/models/Intervention'
import type { InterventionUndo } from '@generated/api/models/InterventionUndo'
import type { EquipmentRow, TaskRow } from '@/lib/rows'
import { UNDO_CHANGED_SINCE, nextDateText, resultLines, undoBatch, undoChangedSinceText } from '@/lib/logWorkResult'
import type { LogWorkUndoApi } from '@/lib/logWorkResult'

// The rules of Log work's result and Undo (doc/gui/interventions.md, "The
// result" and "Undo"; doc/data-model.md, "Logging several jobs"): the lines of
// the result dialog — each task with its next date, a one-off repair in the
// history — and the undo token sent back as it is, with the words of a
// refusal. Pages only render them.

function task(fields: Partial<TaskRow> & { id: number, name: string }): TaskRow {
  return { equipmentId: 10, kind: 'interval', ...fields } as TaskRow
}

function equipment(fields: Partial<EquipmentRow> & { id: number, name: string }): EquipmentRow {
  return { tracksHours: false, hours: null, ...fields } as EquipmentRow
}

const engine = equipment({ id: 10, name: 'Main Engine', tracksHours: true, hours: 512 })
const winch = equipment({ id: 11, name: 'Port Winch' })

// A fixed reader's now, midday UTC so the year reads the same in every timezone.
const NOW = new Date('2026-06-24T12:00:00Z')

describe('nextDateText: the right-hand text of a saved task', () => {
  it('reads the next date and the next hours, joined with "or"', () => {
    const t = task({ id: 1, name: 'Oil change', dueStatus: 'ok', dueTrigger: 'months', dueInDays: 30, nextDueDate: '2026-07-24', nextDueHours: 612 })
    expect(nextDateText(t, NOW)).toBe('Next: Jul 24 or 612\u00a0h')
  })

  it('reads the next date alone, or the next hours alone', () => {
    expect(nextDateText(task({ id: 1, name: 'A', dueStatus: 'ok', nextDueDate: '2026-07-24' }), NOW)).toBe('Next: Jul 24')
    expect(nextDateText(task({ id: 1, name: 'A', dueStatus: 'ok', nextDueHours: 612 }), NOW)).toBe('Next: 612\u00a0h')
  })

  it('says how late a task logged with an old date still is', () => {
    const late = task({ id: 1, name: 'A', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -12, nextDueDate: '2026-06-12' })
    expect(nextDateText(late, NOW)).toBe('Still 12 days late')
    const dueToday = task({ id: 1, name: 'A', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: 0, nextDueDate: '2026-06-24' })
    expect(nextDateText(dueToday, NOW)).toBe('Still due today')
    const overHours = task({ id: 1, name: 'A', dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -5, nextDueHours: 507 })
    expect(nextDateText(overHours, NOW)).toBe('Still 5\u00a0h over')
  })

  it('falls back to the timing text when there is no next date, and to nothing for a task never due', () => {
    const incomplete = task({ id: 1, name: 'A', dueStatus: 'incomplete', missing: ['expiry_date'] })
    expect(nextDateText(incomplete, NOW)).toBe('May be overdue')
    const noDate = task({ id: 1, name: 'A', dueStatus: 'ok' })
    expect(nextDateText(noDate, NOW)).toBe('No date yet')
    const neverDue = task({ id: 1, name: 'A' })
    expect(nextDateText(neverDue, NOW)).toBeNull()
  })
})

describe('resultLines: one line per saved job, in the order saved', () => {
  const oilTask = task({ id: 1, name: 'Oil change', equipmentId: 10, dueStatus: 'ok', nextDueDate: '2026-07-24' })
  const saved = [
    { id: 41, taskId: 1, equipmentId: 10 },
    { id: 42, taskId: null, exceptionalLabel: 'Fixed the bilge pump', equipmentId: 11 },
  ] as Intervention[]

  it('names each task with its equipment and its next date', () => {
    const lines = resultLines(saved, [oilTask], [engine, winch], NOW)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toEqual({ key: '41', name: 'Oil change', equipmentName: 'Main Engine', text: 'Next: Jul 24' })
  })

  it('reads a one-off repair "In the history"', () => {
    const lines = resultLines(saved, [oilTask], [engine, winch], NOW)
    expect(lines[1]).toEqual({ key: '42', name: 'Fixed the bilge pump', equipmentName: 'Port Winch', text: 'In the history' })
  })

  it('keeps the line of a job whose task or equipment is gone, without a name or a next date', () => {
    const lines = resultLines(saved, [], [], NOW)
    expect(lines[0]).toEqual({ key: '41', name: '', equipmentName: '', text: null })
    expect(lines[1]).toEqual({ key: '42', name: 'Fixed the bilge pump', equipmentName: '', text: 'In the history' })
  })

  it('keys a line by what identifies the job when the answer gave no id', () => {
    const noIds = [
      { taskId: 1, equipmentId: 10 },
      { taskId: null, exceptionalLabel: 'Fixed the bilge pump', equipmentId: 11 },
    ] as Intervention[]
    const lines = resultLines(noIds, [oilTask], [engine, winch], NOW)
    expect(lines.map(line => line.key)).toEqual(['task-1', 'one-off-Fixed the bilge pump'])
  })
})

describe('undoBatch: the token sent back as it is', () => {
  const token = {
    interventions: [{ id: 41, updatedAt: new Date('2026-06-24T10:00:00Z') }],
    equipments: [],
    tasks: [],
  } as InterventionUndo

  it('resolves to null when the jobs are taken back, and sends the token back as it is', async () => {
    const calls: { slug: string, interventionUndo: InterventionUndo }[] = []
    const api: LogWorkUndoApi = { undoInterventionBatch: async req => { calls.push(req) } }
    expect(await undoBatch('my-space', token, api)).toBeNull()
    expect(calls).toHaveLength(1)
    expect(calls[0].slug).toBe('my-space')
    expect(calls[0].interventionUndo).toBe(token)
  })

  it('says the words of the spec when something changed since', async () => {
    const api: LogWorkUndoApi = {
      undoInterventionBatch: async () => {
        throw new ResponseError(new Response(JSON.stringify({ error: 'Something changed since' }), { status: 409 }))
      },
    }
    expect(await undoBatch('my-space', token, api)).toBe(UNDO_CHANGED_SINCE)
    expect(UNDO_CHANGED_SINCE).toBe('Something changed since. Delete these jobs from the history instead.')
  })

  it('gives the server\'s reason for another refusal, and a fallback when nothing answers', async () => {
    const refused: LogWorkUndoApi = {
      undoInterventionBatch: async () => {
        throw new ResponseError(new Response(JSON.stringify({ error: 'Space not found' }), { status: 404 }))
      },
    }
    expect(await undoBatch('my-space', token, refused)).toBe('Space not found')
    const unreachable: LogWorkUndoApi = {
      undoInterventionBatch: async () => { throw new Error('network down') },
    }
    expect(await undoBatch('my-space', token, unreachable)).toBe('Failed to undo the jobs')
  })
})

describe('the result texts resolve when called, so a language change changes them', () => {
  const FR = {
    'In the history': 'Dans l’historique',
    'Something changed since. Delete these jobs from the history instead.':
      'Quelque chose a changé depuis. Supprimez ces jobs depuis l’historique.',
    'Failed to undo the jobs': 'Échec de l’annulation des jobs',
  }

  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: FR })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('resolves the one-off repair line in the language in use', () => {
    const saved = [{ id: 42, taskId: null, exceptionalLabel: 'Fixed the bilge pump', equipmentId: 11 }] as Intervention[]
    const lines = resultLines(saved, [], [winch], NOW)
    expect(lines[0].text).toBe('Dans l’historique')
  })

  it('resolves the words of a refused undo in the language in use', async () => {
    const token = { interventions: [], equipments: [], tasks: [] } as InterventionUndo
    const changed: LogWorkUndoApi = {
      undoInterventionBatch: async () => {
        throw new ResponseError(new Response(JSON.stringify({ error: 'Something changed since' }), { status: 409 }))
      },
    }
    expect(await undoBatch('my-space', token, changed)).toBe('Quelque chose a changé depuis. Supprimez ces jobs depuis l’historique.')
    expect(undoChangedSinceText()).toBe('Quelque chose a changé depuis. Supprimez ces jobs depuis l’historique.')
    const unreachable: LogWorkUndoApi = {
      undoInterventionBatch: async () => { throw new Error('network down') },
    }
    expect(await undoBatch('my-space', token, unreachable)).toBe('Échec de l’annulation des jobs')
  })
})
