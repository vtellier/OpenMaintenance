import { afterEach, describe, expect, it, vi } from 'vitest'
import { cardDueSoonText, cardStatusLine, groupHeaderLine, tasksByEquipment } from '@/lib/equipmentCard'
import type { CardEquipment, CardTask } from '@/lib/equipmentCard'

// The one line of an equipment's card, and the worst line of a group's
// section header (doc/gui/equipments.md, "Card" and "Section header").
// Issue #322.

afterEach(() => {
  vi.useRealTimers()
})

// Noon on 22 June 2026, local time: the same day in every timezone.
const NOW = new Date(2026, 5, 22, 12)

const overdue = (id: number, extra: Partial<CardTask> = {}): CardTask =>
  ({ id, name: 'Task ' + id, dueStatus: 'overdue', urgency: 1.5, ...extra })
const incomplete = (id: number, extra: Partial<CardTask> = {}): CardTask =>
  ({ id, name: 'Task ' + id, dueStatus: 'incomplete', ...extra })
const dueSoonMonths = (id: number, urgency: number, nextDueDate: string | null = '2026-07-15'): CardTask =>
  ({ id, name: 'Task ' + id, dueStatus: 'due_soon', dueTrigger: 'months', dueInDays: 23, nextDueDate, urgency })
const dueSoonHours = (id: number, urgency: number, dueInHours: number = 118): CardTask =>
  ({ id, name: 'Task ' + id, dueStatus: 'due_soon', dueTrigger: 'hours', dueInHours, urgency })
const ok = (id: number): CardTask => ({ id, name: 'Task ' + id, dueStatus: 'ok', urgency: 0.2 })
const aside = (reason: 'professional' | 'part' | 'moment' | 'other') => ({ reason, since: '2026-01-01' })

const inService: CardEquipment = {}
const noReading: CardEquipment = { missing: ['hours_reading'] }

describe('cardStatusLine', () => {
  it("reads an out-of-service equipment's date, whatever its tasks", () => {
    vi.useFakeTimers({ now: NOW })
    expect(cardStatusLine([], { decommissionedAt: '2024-03-03' }, NOW))
      .toEqual({ text: 'Out of service since Mar 3, 2024', color: 'muted' })
    expect(cardStatusLine([overdue(1)], { decommissionedAt: '2026-06-01' }, NOW))
      .toEqual({ text: 'Out of service since Jun 1', color: 'muted' })
  })

  it('counts the overdue tasks, not set aside', () => {
    expect(cardStatusLine([overdue(1)], inService, NOW)).toEqual({ text: '1 overdue', color: 'late' })
    expect(cardStatusLine([overdue(1), overdue(2), ok(3)], inService, NOW)).toEqual({ text: '2 overdue', color: 'late' })
  })

  it('leaves set-aside overdue tasks out of the count', () => {
    expect(cardStatusLine([overdue(1, { setAside: aside('professional') })], inService, NOW))
      .toEqual({ text: 'Needs a professional', color: 'muted' })
    expect(cardStatusLine([overdue(1), overdue(2, { setAside: aside('part') })], inService, NOW))
      .toEqual({ text: '1 overdue', color: 'late' })
  })

  it('counts the incomplete tasks, set aside or not, after the overdue ones', () => {
    expect(cardStatusLine([incomplete(1)], inService, NOW)).toEqual({ text: '1 may be overdue', color: 'warning' })
    expect(cardStatusLine([incomplete(1), incomplete(2), incomplete(3)], inService, NOW))
      .toEqual({ text: '3 may be overdue', color: 'warning' })
    expect(cardStatusLine([incomplete(1, { setAside: aside('professional') })], inService, NOW))
      .toEqual({ text: '1 may be overdue', color: 'warning' })
    expect(cardStatusLine([overdue(1), incomplete(2)], inService, NOW)).toEqual({ text: '1 overdue', color: 'late' })
  })

  it("reads the equipment's own missing reading when no task is incomplete", () => {
    expect(cardStatusLine([], noReading, NOW)).toEqual({ text: 'No reading yet', color: 'warning' })
    expect(cardStatusLine([ok(1)], noReading, NOW)).toEqual({ text: 'No reading yet', color: 'warning' })
    expect(cardStatusLine([incomplete(1)], noReading, NOW)).toEqual({ text: '1 may be overdue', color: 'warning' })
    expect(cardStatusLine([overdue(1)], noReading, NOW)).toEqual({ text: '1 overdue', color: 'late' })
  })

  it("reads the most urgent due-soon task's timing text, not set aside", () => {
    vi.useFakeTimers({ now: NOW })
    expect(cardStatusLine([dueSoonMonths(1, 0.9)], inService, NOW))
      .toEqual({ text: 'Next on Jul 15', color: 'warning' })
    expect(cardStatusLine([dueSoonHours(1, 0.9)], inService, NOW))
      .toEqual({ text: '118\u00a0h left', color: 'warning' })
    // The most urgent one wins.
    expect(cardStatusLine([dueSoonMonths(1, 0.9), dueSoonHours(2, 0.95, 5)], inService, NOW))
      .toEqual({ text: '5\u00a0h left', color: 'warning' })
    // A due-soon task whose driving amount is missing falls back to Due soon.
    expect(cardStatusLine([dueSoonMonths(1, 0.9, null)], inService, NOW))
      .toEqual({ text: 'Due soon', color: 'warning' })
    expect(cardStatusLine([dueSoonHours(1, 0.9, 5)], inService, NOW))
      .toEqual({ text: '5\u00a0h left', color: 'warning' })
    expect(cardStatusLine([{ ...dueSoonMonths(1, 0.9), setAside: aside('moment') }], inService, NOW))
      .toEqual({ text: 'Needs the right moment', color: 'muted' })
  })

  it('says what the set-aside tasks need when they are the only ones that need something', () => {
    expect(cardStatusLine([{ ...ok(1), setAside: aside('professional') }], inService, NOW))
      .toEqual({ text: 'Needs a professional', color: 'muted' })
    expect(cardStatusLine([{ ...ok(1), setAside: aside('part') }], inService, NOW))
      .toEqual({ text: 'Needs a part', color: 'muted' })
    expect(cardStatusLine([
      { ...ok(1), setAside: aside('professional') },
      { ...ok(2), setAside: aside('part') },
    ], inService, NOW)).toEqual({ text: '2 set aside', color: 'muted' })
  })

  it('reads Nothing late when every task is OK, and No maintenance program yet without one', () => {
    expect(cardStatusLine([ok(1), ok(2)], inService, NOW)).toEqual({ text: 'Nothing late', color: 'muted' })
    expect(cardStatusLine([], inService, NOW)).toEqual({ text: 'No maintenance program yet', color: 'muted' })
  })
})

describe('cardDueSoonText', () => {
  it('reads a months task as Next on its date, with the year of another year', () => {
    vi.useFakeTimers({ now: NOW })
    expect(cardDueSoonText(dueSoonMonths(1, 0.9, '2026-07-15'), NOW)).toBe('Next on Jul 15')
    expect(cardDueSoonText(dueSoonMonths(1, 0.9, '2027-01-15'), NOW)).toBe('Next on Jan 15, 2027')
  })

  it('reads an hours task as the hours left, rounded', () => {
    expect(cardDueSoonText(dueSoonHours(1, 0.9, 118), NOW)).toBe('118\u00a0h left')
    expect(cardDueSoonText(dueSoonHours(1, 0.9, 118.6), NOW)).toBe('119\u00a0h left')
    expect(cardDueSoonText(dueSoonHours(1, 0.9, 1500), NOW)).toBe('1,500\u00a0h left')
  })

  it('reads an expiry task as Expires on its date', () => {
    vi.useFakeTimers({ now: NOW })
    expect(cardDueSoonText({ id: 1, dueStatus: 'due_soon', dueTrigger: 'expiry', dueInDays: 23, nextDueDate: '2026-07-15', urgency: 0.9 }, NOW))
      .toBe('Expires Jul 15')
  })

  it('falls back to Due soon when the driving amount is missing', () => {
    expect(cardDueSoonText(dueSoonMonths(1, 0.9, null), NOW)).toBe('Due soon')
    expect(cardDueSoonText({ id: 1, dueStatus: 'due_soon', urgency: 0.9 }, NOW)).toBe('Due soon')
    expect(cardDueSoonText({ id: 1, dueStatus: 'due_soon', dueTrigger: 'hours', urgency: 0.9 }, NOW)).toBe('Due soon')
  })
})

describe('groupHeaderLine', () => {
  const card = (tasks: CardTask[], equipment: CardEquipment = inService) => ({ tasks, equipment })

  it('counts the overdue tasks of all its cards, not set aside', () => {
    expect(groupHeaderLine([card([overdue(1), overdue(2)]), card([overdue(3)])]))
      .toEqual({ text: '3 overdue', color: 'late' })
    expect(groupHeaderLine([card([overdue(1, { setAside: aside('part') })])])).toBeNull()
  })

  it('counts the incomplete tasks of all its cards, after the overdue ones', () => {
    expect(groupHeaderLine([card([incomplete(1)]), card([incomplete(2)])]))
      .toEqual({ text: '2 may be overdue', color: 'warning' })
    expect(groupHeaderLine([card([overdue(1)]), card([incomplete(2)])]))
      .toEqual({ text: '1 overdue', color: 'late' })
  })

  it('reads No reading yet when a card lacks its reading, after the incomplete tasks', () => {
    expect(groupHeaderLine([card([], noReading), card([ok(1)])]))
      .toEqual({ text: 'No reading yet', color: 'warning' })
    expect(groupHeaderLine([card([incomplete(1)]), card([], noReading)]))
      .toEqual({ text: '1 may be overdue', color: 'warning' })
  })

  it('reads Due soon when a card has a due-soon task, after the reading', () => {
    expect(groupHeaderLine([card([dueSoonMonths(1, 0.9)])]))
      .toEqual({ text: 'Due soon', color: 'warning' })
    expect(groupHeaderLine([card([], noReading), card([dueSoonMonths(1, 0.9)])]))
      .toEqual({ text: 'No reading yet', color: 'warning' })
    expect(groupHeaderLine([card([{ ...dueSoonMonths(1, 0.9), setAside: aside('part') }])])).toBeNull()
  })

  it('is none when all is well: OK tasks, no task, set-aside tasks, out-of-service cards', () => {
    expect(groupHeaderLine([card([ok(1)]), card([])])).toBeNull()
    expect(groupHeaderLine([card([{ ...ok(1), setAside: aside('professional') }])])).toBeNull()
    expect(groupHeaderLine([card([overdue(1)], { decommissionedAt: '2024-03-03' })])).toBeNull()
    expect(groupHeaderLine([])).toBeNull()
  })
})

describe('tasksByEquipment', () => {
  it('files each task under its equipment, in the order given', () => {
    expect(tasksByEquipment([
      { id: 1, equipmentId: 2 },
      { id: 2, equipmentId: 1 },
      { id: 3, equipmentId: 2 },
    ])).toEqual({ 1: [{ id: 2, equipmentId: 1 }], 2: [{ id: 1, equipmentId: 2 }, { id: 3, equipmentId: 2 }] })
  })

  it('files a task with no equipment under 0, and has no entry for an equipment with no task', () => {
    const orphan: { id: number, equipmentId?: number } = { id: 1 }
    expect(tasksByEquipment([orphan])).toEqual({ 0: [orphan] })
    expect(tasksByEquipment([])).toEqual({})
  })
})
