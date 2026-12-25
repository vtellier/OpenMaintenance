import { describe, expect, it } from 'vitest'
import { DO_NEXT_CARDS, doNextEmptyText, doNextTasks, someMayBeOverdue, overdueCountText, seeMoreText } from '@/lib/doNext'

// Do next (doc/gui/dashboard.md, "Do next"): the overdue tasks not set
// aside, most urgent first; the first three as cards, the rest unfolded.

type Task = Parameters<typeof doNextTasks>[0][number]

const names = (tasks: Task[]) => doNextTasks(tasks).map(t => t.name)

describe('doNextTasks', () => {
  it('holds the overdue tasks, most urgent first', () => {
    expect(names([
      { id: 1, name: 'Belt', dueStatus: 'overdue', urgency: 1.1 },
      { id: 2, name: 'Impeller', dueStatus: 'overdue', urgency: 1.8 },
      { id: 3, name: 'Oil change', dueStatus: 'overdue', urgency: 1.5 },
    ])).toEqual(['Impeller', 'Oil change', 'Belt'])
  })

  it('leaves out the tasks that are not overdue, and the ones set aside', () => {
    expect(names([
      { id: 1, name: 'Late', dueStatus: 'overdue', urgency: 1.2 },
      { id: 2, name: 'Soon', dueStatus: 'due_soon', urgency: 0.9 },
      { id: 3, name: 'Fine', dueStatus: 'ok', urgency: 0.2 },
      { id: 4, name: 'Unknown', dueStatus: 'incomplete' },
      { id: 5, name: 'No status', urgency: 3 },
      { id: 6, name: 'Parked', dueStatus: 'overdue', urgency: 2, setAside: { reason: 'part', since: '2026-01-01' } },
    ])).toEqual(['Late'])
  })

  it('breaks a tie by name, then by id, as urgency order does', () => {
    expect(names([
      { id: 5, name: 'Oil change', dueStatus: 'overdue', urgency: 1.5 },
      { id: 6, name: 'Belt', dueStatus: 'overdue', urgency: 1.5 },
      { id: 4, name: 'Oil change', dueStatus: 'overdue', urgency: 1.5 },
    ])).toEqual(['Belt', 'Oil change', 'Oil change'])
    expect(doNextTasks([
      { id: 5, name: 'Oil change', dueStatus: 'overdue', urgency: 1.5 },
      { id: 4, name: 'Oil change', dueStatus: 'overdue', urgency: 1.5 },
    ]).map(t => t.id)).toEqual([4, 5])
  })

  it('does not reorder the list it is given', () => {
    const tasks: Task[] = [
      { id: 1, name: 'B', dueStatus: 'overdue', urgency: 1.2 },
      { id: 2, name: 'A', dueStatus: 'overdue', urgency: 1.8 },
    ]
    doNextTasks(tasks)
    expect(tasks.map(t => t.name)).toEqual(['B', 'A'])
  })
})

describe('overdueCountText', () => {
  it('reads the count of the late tasks, and nothing when none is', () => {
    expect(overdueCountText(0)).toBe('')
    expect(overdueCountText(1)).toBe('1 overdue')
    expect(overdueCountText(9)).toBe('9 overdue')
  })
})

describe('doNextEmptyText', () => {
  it('promises being up to date when no task may be overdue', () => {
    expect(doNextEmptyText(false)).toBe(
      'Nothing is late: you are up to date with every maintenance program. The next work is in the timeline below.',
    )
  })

  it('promises nothing when some task may be overdue: the app cannot date it', () => {
    expect(doNextEmptyText(true)).toBe('No task is known to be late.')
  })
})

describe('someMayBeOverdue', () => {
  it('is true when some task is incomplete, set aside or not', () => {
    // A variable, not a literal: a task row carries more than its due status.
    const parked = [{ dueStatus: 'incomplete' as const, setAside: { reason: 'part', since: '2026-01-01' } }]
    expect(someMayBeOverdue([{ dueStatus: 'overdue' }, { dueStatus: 'incomplete' }])).toBe(true)
    expect(someMayBeOverdue(parked)).toBe(true)
    expect(someMayBeOverdue([{ dueStatus: 'overdue' }, { dueStatus: 'due_soon' }, { dueStatus: 'ok' }, {}])).toBe(false)
    expect(someMayBeOverdue([])).toBe(false)
  })
})

describe('seeMoreText', () => {
  it('offers the rest of the overdue tasks, and folds them back', () => {
    expect(seeMoreText(6, false)).toBe('See 6 more overdue')
    expect(seeMoreText(1, false)).toBe('See 1 more overdue')
    expect(seeMoreText(6, true)).toBe('Show fewer')
  })
})

describe('DO_NEXT_CARDS', () => {
  it('is the three first cards of the spec', () => {
    expect(DO_NEXT_CARDS).toBe(3)
  })
})
