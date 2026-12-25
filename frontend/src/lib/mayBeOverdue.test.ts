import { describe, expect, it } from 'vitest'
import { MAY_BE_OVERDUE_LINKS, mayBeOverdue, mayBeOverdueMissingText, mayBeOverdueTasks, mayBeOverdueTitle } from '@/lib/mayBeOverdue'
import type { TaskRow } from '@/lib/rows'

// The Tasks that may be overdue block of Home (doc/gui/dashboard.md, "Tasks
// that may be overdue"): the incomplete tasks, set aside included, and what
// the block says of what they lack. Pages only render what these rules give.

function task(fields: Partial<TaskRow> = {}): TaskRow {
  return { id: 1, equipmentId: 10, name: 'Engine oil', dueStatus: 'incomplete', ...fields } as TaskRow
}

describe('mayBeOverdue', () => {
  it('is true on an incomplete task in service', () => {
    expect(mayBeOverdue({ dueStatus: 'incomplete' })).toBe(true)
    expect(mayBeOverdue({ dueStatus: 'incomplete' }, false)).toBe(true)
  })

  it('is false on a task with a due status, with none, or on an out-of-service equipment', () => {
    expect(mayBeOverdue({ dueStatus: 'overdue' })).toBe(false)
    expect(mayBeOverdue({ dueStatus: 'ok' })).toBe(false)
    expect(mayBeOverdue({})).toBe(false)
    expect(mayBeOverdue({ dueStatus: 'incomplete' }, true)).toBe(false)
  })
})

describe('mayBeOverdueTasks', () => {
  it('holds the incomplete tasks, most urgent first', () => {
    const tasks = [
      task({ id: 1, name: 'Soon', dueStatus: 'due_soon', urgency: 0.9 }),
      task({ id: 2, name: 'Late', dueStatus: 'overdue', urgency: 1.2 }),
      task({ id: 3, name: 'B unknown', dueStatus: 'incomplete' }),
      task({ id: 4, name: 'A unknown', dueStatus: 'incomplete' }),
      task({ id: 5, name: 'Fine', dueStatus: 'ok' }),
      // A decommissioned equipment's tasks have no due status.
      task({ id: 6, name: 'Gone', dueStatus: undefined }),
    ]
    expect(mayBeOverdueTasks(tasks).map(t => t.name)).toEqual(['A unknown', 'B unknown'])
  })

  it('keeps a set-aside task: what it lacks is a value, not the work', () => {
    const aside = task({ id: 2, name: 'Parked', setAside: { reason: 'part', since: '2026-01-01' } })
    expect(mayBeOverdueTasks([aside]).map(t => t.name)).toEqual(['Parked'])
  })

  it('orders by urgency within the incomplete tasks', () => {
    const tasks = [
      task({ id: 1, name: 'Low', urgency: 0.2 }),
      task({ id: 2, name: 'High', urgency: 0.9 }),
      task({ id: 3, name: 'None' }),
    ]
    expect(mayBeOverdueTasks(tasks).map(t => t.name)).toEqual(['High', 'Low', 'None'])
  })
})

describe('mayBeOverdueTitle', () => {
  it('reads 1 task may be overdue, then N tasks may be overdue', () => {
    expect(mayBeOverdueTitle(1)).toBe('1 task may be overdue')
    expect(mayBeOverdueTitle(3)).toBe('3 tasks may be overdue')
  })
})

describe('the leading links', () => {
  it('names the first two tasks, the rest counting as and N more', () => {
    expect(MAY_BE_OVERDUE_LINKS).toBe(2)
  })
})

describe('mayBeOverdueMissingText', () => {
  it('says what is missing when only one kind is, over all the tasks', () => {
    expect(mayBeOverdueMissingText([task({ missing: ['date_baseline'] })])).toBe("The app doesn't know when they were last done.")
    expect(mayBeOverdueMissingText([task({ missing: ['date_baseline'] }), task({ id: 2, missing: ['date_baseline'] })])).toBe("The app doesn't know when they were last done.")
    expect(mayBeOverdueMissingText([task({ missing: ['expiry_date'] })])).toBe("The app doesn't know their expiry date.")
    expect(mayBeOverdueMissingText([task({ missing: ['hours_reading'] })])).toBe("The app doesn't know the hour meter's reading.")
  })

  it('asks for a date or a reading when more than one kind is missing', () => {
    // Two kinds over two tasks.
    expect(mayBeOverdueMissingText([task({ missing: ['date_baseline'] }), task({ id: 2, missing: ['expiry_date'] })])).toBe('The app needs a date or a reading to follow them.')
    // Two kinds on one task.
    expect(mayBeOverdueMissingText([task({ missing: ['date_baseline', 'hours_reading'] })])).toBe('The app needs a date or a reading to follow them.')
  })
})
