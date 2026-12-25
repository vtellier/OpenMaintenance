import { describe, expect, it } from 'vitest'
import {
  EMPTY_CANT_DO_YET_TEXT, EMPTY_COMING_UP_TEXT, EMPTY_DO_NEXT_TEXT, EMPTY_EQUIPMENT_TEXT,
  emptySpaceAdd, isEmptySpace,
} from '@/lib/emptySpace'
import type { EquipmentRow, TaskRow } from '@/lib/rows'

// The empty space of Home (doc/gui/dashboard.md, "Empty space"): a space with
// no equipment yet, or no task yet. Issue #325, slice 5.

function eq(id: number, name: string, extra: Partial<EquipmentRow> = {}): EquipmentRow {
  return { id, name, ...extra } as EquipmentRow
}

const task = { id: 1, equipmentId: 1, name: 'Task' } as TaskRow

describe('isEmptySpace', () => {
  it('is empty with no equipment yet', () => {
    expect(isEmptySpace([], [])).toBe(true)
  })

  it('is empty with an equipment but no task yet', () => {
    expect(isEmptySpace([eq(1, 'Boat')], [])).toBe(true)
  })

  it('is not empty once the space has an equipment and a task', () => {
    expect(isEmptySpace([eq(1, 'Boat')], [task])).toBe(false)
  })
})

describe('the lines of an empty space', () => {
  it('says what each section will hold, in the spec\'s words', () => {
    expect(EMPTY_DO_NEXT_TEXT).toBe('The most urgent work of your maintenance programs will be here.')
    expect(EMPTY_COMING_UP_TEXT).toBe('What is due in the next months will show on a timeline.')
    expect(EMPTY_CANT_DO_YET_TEXT).toBe('Work that needs a professional or a part first can wait here.')
    expect(EMPTY_EQUIPMENT_TEXT).toBe("Your boat's engine, your car, your boiler: each with its maintenance program, photos and documents.")
  })
})

describe('emptySpaceAdd', () => {
  it('offers Add your first equipment when there is none, to the Equipments list', () => {
    expect(emptySpaceAdd('my-space', [])).toEqual({ label: 'Add your first equipment', href: '/s/my-space/equipments' })
  })

  it('offers Add a task when there is an equipment, to the first in service\'s page', () => {
    expect(emptySpaceAdd('my-space', [eq(2, 'Beta'), eq(1, 'Alpha')]))
      .toEqual({ label: 'Add a task', href: '/s/my-space/equipments/1' })
  })

  it('skips a decommissioned equipment for Add a task', () => {
    expect(emptySpaceAdd('my-space', [eq(1, 'Old', { decommissionedAt: '2025-01-01' }), eq(2, 'New')]))
      .toEqual({ label: 'Add a task', href: '/s/my-space/equipments/2' })
  })

  it('falls back to the Equipments list when no equipment is in service', () => {
    expect(emptySpaceAdd('my-space', [eq(1, 'Old', { decommissionedAt: '2025-01-01' })]))
      .toEqual({ label: 'Add a task', href: '/s/my-space/equipments' })
  })
})
