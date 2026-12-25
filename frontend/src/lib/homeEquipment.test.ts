import { describe, expect, it } from 'vitest'
import { HOME_EQUIPMENT_CARDS_COMPUTER, HOME_EQUIPMENT_CARDS_PHONE, equipmentStatusRank, homeEquipmentCards, seeAllText } from '@/lib/homeEquipment'
import type { EquipmentRow, TaskRow } from '@/lib/rows'

// Home's Equipment section (doc/gui/dashboard.md, "Equipment"; doc/data-model.md,
// "Equipment status"): the equipments in service with the worst status first,
// then by name, as cards. Issue #325, slice 5.

function eq(id: number, name: string, extra: Partial<EquipmentRow> = {}): EquipmentRow {
  return { id, name, ...extra } as EquipmentRow
}

function task(id: number, equipmentId: number, dueStatus: TaskRow['dueStatus'], extra: Partial<TaskRow> = {}): TaskRow {
  return { id, equipmentId, name: 'Task ' + id, dueStatus, ...extra } as TaskRow
}

const aside = { reason: 'professional' as const, since: '2026-01-01' }

describe('equipmentStatusRank', () => {
  it('ranks the statuses worst first: overdue, incomplete, due soon, OK, none', () => {
    const e = eq(1, 'Boat')
    expect(equipmentStatusRank(e, [task(1, 1, 'overdue')])).toBeLessThan(equipmentStatusRank(e, [task(1, 1, 'incomplete')]))
    expect(equipmentStatusRank(e, [task(1, 1, 'incomplete')])).toBeLessThan(equipmentStatusRank(e, [task(1, 1, 'due_soon')]))
    expect(equipmentStatusRank(e, [task(1, 1, 'due_soon')])).toBeLessThan(equipmentStatusRank(e, [task(1, 1, 'ok')]))
    expect(equipmentStatusRank(e, [task(1, 1, 'ok')])).toBeLessThan(equipmentStatusRank(e, []))
  })

  it('takes the worst of the equipment\'s tasks', () => {
    const e = eq(1, 'Boat')
    expect(equipmentStatusRank(e, [task(1, 1, 'ok'), task(2, 1, 'overdue'), task(3, 1, 'due_soon')]))
      .toBe(equipmentStatusRank(e, [task(1, 1, 'overdue')]))
  })

  it('counts a set-aside task only when it is incomplete', () => {
    const e = eq(1, 'Boat')
    // A set-aside overdue task does not make the equipment look late.
    expect(equipmentStatusRank(e, [task(1, 1, 'overdue', { setAside: aside })])).toBe(equipmentStatusRank(e, []))
    // A set-aside incomplete task still counts.
    expect(equipmentStatusRank(e, [task(1, 1, 'incomplete', { setAside: aside })]))
      .toBe(equipmentStatusRank(e, [task(1, 1, 'incomplete')]))
  })

  it('counts the equipment\'s own missing reading as incomplete, never worse than an overdue task', () => {
    const noReading = eq(1, 'Boat', { missing: ['hours_reading'] })
    expect(equipmentStatusRank(noReading, [])).toBe(equipmentStatusRank(eq(1, 'Boat'), [task(1, 1, 'incomplete')]))
    expect(equipmentStatusRank(noReading, [task(1, 1, 'overdue')])).toBe(equipmentStatusRank(eq(1, 'Boat'), [task(1, 1, 'overdue')]))
  })

  it('ignores a task with no due status, as a decommissioned equipment\'s tasks have', () => {
    expect(equipmentStatusRank(eq(1, 'Boat'), [task(1, 1, undefined)])).toBe(equipmentStatusRank(eq(1, 'Boat'), []))
  })
})

describe('homeEquipmentCards', () => {
  it('puts the worst status first, then by name', () => {
    const equipments = [
      eq(1, 'Alpha', {}),
      eq(2, 'Beta', {}),
      eq(3, 'Gamma', {}),
      eq(4, 'Delta', {}),
      eq(5, 'Epsilon', {}),
    ]
    const tasks = [
      task(1, 3, 'ok'),
      task(2, 5, 'due_soon'),
      task(3, 2, 'overdue'),
      task(4, 4, 'incomplete'),
    ]
    expect(homeEquipmentCards(equipments, tasks, 10).map(e => e.name)).toEqual(['Beta', 'Delta', 'Epsilon', 'Gamma', 'Alpha'])
  })

  it('breaks a status tie by name, then by id', () => {
    const equipments = [eq(2, 'Beta', {}), eq(1, 'Alpha', {}), eq(3, 'Alpha', {})]
    expect(homeEquipmentCards(equipments, [], 10).map(e => e.id)).toEqual([1, 3, 2])
  })

  it('leaves a decommissioned equipment out, whatever its tasks', () => {
    const equipments = [eq(1, 'Old boat', { decommissionedAt: '2025-01-01' }), eq(2, 'New boat', {})]
    const tasks = [task(1, 1, 'overdue'), task(2, 2, 'ok')]
    expect(homeEquipmentCards(equipments, tasks, 10).map(e => e.id)).toEqual([2])
  })

  it('holds at most the limit given', () => {
    const equipments = [1, 2, 3, 4, 5, 6, 7].map(id => eq(id, 'Boat ' + id, {}))
    expect(homeEquipmentCards(equipments, [], HOME_EQUIPMENT_CARDS_PHONE)).toHaveLength(4)
    expect(homeEquipmentCards(equipments, [], HOME_EQUIPMENT_CARDS_COMPUTER)).toHaveLength(5)
    expect(HOME_EQUIPMENT_CARDS_PHONE).toBe(4)
    expect(HOME_EQUIPMENT_CARDS_COMPUTER).toBe(5)
  })

  it('does not reorder the list it is given', () => {
    const equipments = [eq(2, 'Beta', {}), eq(1, 'Alpha', {})]
    homeEquipmentCards(equipments, [], 10)
    expect(equipments.map(e => e.id)).toEqual([2, 1])
  })
})

describe('seeAllText', () => {
  it('counts the equipments in service, not the out-of-service ones the list hides', () => {
    expect(seeAllText([eq(1, 'Alpha', {}), eq(2, 'Beta', {})])).toBe('See all 2')
    expect(seeAllText([eq(1, 'Alpha', {}), eq(2, 'Old', { decommissionedAt: '2025-01-01' })])).toBe('See all 1')
    expect(seeAllText([eq(1, 'Old', { decommissionedAt: '2025-01-01' })])).toBe('See all 0')
  })
})
