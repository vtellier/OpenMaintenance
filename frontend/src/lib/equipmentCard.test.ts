import { afterEach, describe, expect, it, vi } from 'vitest'
import { CARD_TASK_NAME_MAX, cardClassName, cardHoursClassName, cardStatusLine, cropText, lastInterventionText, tasksByEquipment } from '@/lib/equipmentCard'

// What an equipment's card says (doc/gui/equipments.md, "Card content").

afterEach(() => {
  vi.useRealTimers()
})

describe('cropText', () => {
  it('keeps a text of up to 30 characters whole', () => {
    expect(CARD_TASK_NAME_MAX).toBe(30)
    const thirty = 'a'.repeat(30)
    expect(cropText(thirty)).toBe(thirty)
    expect(cropText('Oil change')).toBe('Oil change')
    expect(cropText('')).toBe('')
  })

  it('cuts a longer text at 30 characters and adds an ellipsis', () => {
    expect(cropText('a'.repeat(31))).toBe('a'.repeat(30) + '…')
    expect(cropText('Replace the raw water pump impeller and gasket')).toBe('Replace the raw water pump imp…')
  })

  it('counts an emoji as one character and never splits it', () => {
    const name = '🔧'.repeat(31)
    expect(cropText(name)).toBe('🔧'.repeat(30) + '…')
    expect(cropText('🔧'.repeat(30))).toBe('🔧'.repeat(30))
  })

  it('takes another limit', () => {
    expect(cropText('Oil change', 3)).toBe('Oil…')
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
    expect(tasksByEquipment([orphan])).toEqual({ 0: [{ id: 1 }] })
    expect(tasksByEquipment([])).toEqual({})
  })
})

describe('lastInterventionText', () => {
  const tasks = [{ id: 10, name: 'Oil change' }]
  // Noon on 22 June 2026, local time: the same day in every timezone.
  const NOW = new Date(2026, 5, 22, 12)

  it("names the latest intervention's task and date", () => {
    vi.useFakeTimers({ now: NOW })
    expect(lastInterventionText({ taskId: 10, date: '2026-04-12' }, tasks)).toBe('Last: Oil change, 12 Apr')
  })

  it('says so when there is none', () => {
    expect(lastInterventionText(null, tasks)).toBe('No intervention yet')
  })

  it('is labelled with the exceptional label when there is no task (#179)', () => {
    vi.useFakeTimers({ now: NOW })
    expect(lastInterventionText({ exceptionalLabel: 'Hull repaint', date: '2026-04-12' }, tasks)).toBe('Last: Hull repaint, 12 Apr')
  })

  it('leaves the name empty for an unknown task, and the date for a missing one', () => {
    vi.useFakeTimers({ now: NOW })
    expect(lastInterventionText({ taskId: 999, date: '2026-04-12' }, tasks)).toBe('Last: , 12 Apr')
    expect(lastInterventionText({ taskId: 10 }, tasks)).toBe('Last: Oil change, ')
  })

  it('keeps the year of a date of another year', () => {
    vi.useFakeTimers({ now: NOW })
    expect(lastInterventionText({ taskId: 10, date: '2025-04-12' }, tasks)).toBe('Last: Oil change, 12 Apr 2025')
  })
})

describe('cardStatusLine', () => {
  const overdue = (id: number, name: string, urgency: number, dueInHours: number) =>
    ({ id, name, dueStatus: 'overdue' as const, urgency, dueTrigger: 'hours' as const, dueInHours })
  const dueSoon = (id: number, name: string, urgency: number, dueInDays: number) =>
    ({ id, name, dueStatus: 'due_soon' as const, urgency, dueTrigger: 'months' as const, dueInDays })
  const ok = (id: number, name: string) => ({ id, name, dueStatus: 'ok' as const, urgency: 0.2, dueTrigger: 'months' as const, dueInDays: 120 })

  it('names the one overdue task and its timing text', () => {
    expect(cardStatusLine([overdue(1, 'Oil change', 1.2, -120), ok(2, 'Impeller')], {}))
      .toEqual({ status: 'overdue', text: 'Oil change — 120 h over' })
  })

  it('crops the name of the one task to 30 characters', () => {
    expect(cardStatusLine([dueSoon(1, 'Replace the raw water pump impeller and gasket', 0.9, 12)], {}))
      .toEqual({ status: 'due_soon', text: 'Replace the raw water pump imp… — in 12 days' })
  })

  it("counts the tasks with the worst status and gives the most urgent one's timing text", () => {
    expect(cardStatusLine([
      overdue(1, 'Oil change', 1.1, -20),
      dueSoon(2, 'Belt', 0.95, 3),
      overdue(3, 'Impeller', 1.8, -150),
      overdue(4, 'Anodes', 1.3, -40),
    ], {})).toEqual({ status: 'overdue', text: '3 overdue — most urgent 150 h over' })
  })

  it('counts only the due soon tasks when none is overdue', () => {
    expect(cardStatusLine([dueSoon(1, 'Belt', 0.9, 10), dueSoon(2, 'Filter', 0.97, 2), ok(3, 'Impeller')], {}))
      .toEqual({ status: 'due_soon', text: '2 tasks — most urgent in 2 days' })
  })

  it('picks the most urgent one by name, then id, on a tie in urgency', () => {
    expect(cardStatusLine([
      { id: 2, name: 'Oil change', dueStatus: 'overdue', urgency: 1.5, dueTrigger: 'months', dueInDays: -3 },
      { id: 1, name: 'Belt', dueStatus: 'overdue', urgency: 1.5, dueTrigger: 'months', dueInDays: -9 },
    ], {})).toEqual({ status: 'overdue', text: '2 overdue — most urgent 9 days late' })
  })

  it('leaves the timing text out when it is empty', () => {
    expect(cardStatusLine([{ id: 1, name: 'Oil change', dueStatus: 'overdue', urgency: 1 }], {}))
      .toEqual({ status: 'overdue', text: 'Oil change' })
    expect(cardStatusLine([
      { id: 1, name: 'Oil change', dueStatus: 'overdue', urgency: 1 },
      { id: 2, name: 'Belt', dueStatus: 'overdue', urgency: 2 },
    ], {})).toEqual({ status: 'overdue', text: '2 overdue' })
  })

  it('reads All clear! when every task is OK', () => {
    expect(cardStatusLine([ok(1, 'Oil change'), ok(2, 'Impeller')], {})).toEqual({ status: 'ok', text: 'All clear!' })
  })

  it('has no line for an equipment with no task, or a decommissioned one', () => {
    expect(cardStatusLine([], {})).toBeNull()
    // A decommissioned equipment's tasks have no due status.
    expect(cardStatusLine([{ id: 1, name: 'Oil change' }], {})).toBeNull()
  })

  // Issue #103.
  const incomplete = (id: number, name: string) =>
    ({ id, name, dueStatus: 'incomplete' as const, dueTrigger: 'expiry' as const, missing: ['expiry_date' as const] })

  it('names the one incomplete task and what it lacks', () => {
    expect(cardStatusLine([incomplete(1, 'Replace CO2 cartridge'), dueSoon(2, 'Belt', 0.9, 10)], {}))
      .toEqual({ status: 'incomplete', text: 'Replace CO2 cartridge — no expiry date' })
  })

  it('counts several incomplete tasks, with no amount', () => {
    expect(cardStatusLine([incomplete(1, 'Cartridge'), incomplete(2, 'Flares'), incomplete(3, 'Raft')], {}))
      .toEqual({ status: 'incomplete', text: '3 tasks' })
  })

  it('says the reading is missing when no task is incomplete, and an overdue task still wins', () => {
    const noReading = { missing: ['hours_reading' as const] }
    expect(cardStatusLine([], noReading)).toEqual({ status: 'incomplete', text: 'No hour meter reading' })
    expect(cardStatusLine([overdue(1, 'Oil change', 1.2, -120)], noReading))
      .toEqual({ status: 'overdue', text: 'Oil change — 120 h over' })
  })
})

describe('cardClassName', () => {
  it("dims a decommissioned equipment's card", () => {
    expect(cardClassName({ decommissionedAt: '2024-03-03' })).toBe('equipment-card equipment-card--decommissioned')
    expect(cardClassName({})).toBe('equipment-card')
  })
})

describe('cardHoursClassName', () => {
  const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

  it('emphasizes a very stale reading, or none', () => {
    expect(cardHoursClassName({ hoursUpdatedAt: daysAgo(40) })).toBe('very-stale')
    expect(cardHoursClassName({})).toBe('very-stale')
  })

  it('does not emphasize a fresher one', () => {
    expect(cardHoursClassName({ hoursUpdatedAt: daysAgo(10) })).toBe('')
  })

  it("never emphasizes a decommissioned equipment's reading", () => {
    expect(cardHoursClassName({ hoursUpdatedAt: daysAgo(400), decommissionedAt: '2024-03-03' })).toBe('')
  })
})
