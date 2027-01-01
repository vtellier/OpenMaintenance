import { isDecommissioned } from '@/lib/decommissioning'
import type { EquipmentRow, TaskRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'
import { compareNames } from '@/lib/locale'

// The empty space of Home (doc/gui/dashboard.md, "Empty space"): a space with
// no equipment yet, or no task yet, keeps its four sections, each with one
// line that says what will be there, so a new user sees what the app does.
// Pages only render.

/** Whether the space is empty: no equipment yet, or no task yet (doc/gui/dashboard.md, "Empty space"). */
export function isEmptySpace(equipments: EquipmentRow[], tasks: TaskRow[]): boolean {
  return equipments.length === 0 || tasks.length === 0
}

/** The line of each section of an empty space (doc/gui/dashboard.md, "Empty space"). */
export const EMPTY_DO_NEXT_TEXT = 'The most urgent work of your maintenance programs will be here.'
export const EMPTY_COMING_UP_TEXT = 'What is due in the next months will show on a timeline.'
export const EMPTY_CANT_DO_YET_TEXT = 'Work that needs a professional or a part first can wait here.'
export const EMPTY_EQUIPMENT_TEXT = "Your boat's engine, your car, your boiler: each with its maintenance program, photos and documents."

/** The button under Do next's line in an empty space: what it says and where it leads. */
export interface EmptySpaceAdd {
  label: string
  href: string
}

/**
 * The button under Do next's line in an empty space (doc/gui/dashboard.md,
 * "Empty space"): Add your first equipment when there is none, Add a task
 * when there is one. Add a task leads to the first equipment in service's
 * page, by name, where a task is added; when none is in service, to the
 * Equipments list.
 */
export function emptySpaceAdd(slug: string, equipments: EquipmentRow[]): EmptySpaceAdd {
  if (equipments.length === 0) {
    return { label: 'Add your first equipment', href: spacePath(slug, '/equipments') }
  }
  const first = equipments
    .filter(e => e.id != null && !isDecommissioned(e))
    .sort((a, b) => compareNames(a.name, b.name) || (a.id ?? 0) - (b.id ?? 0))[0]
  return {
    label: 'Add a task',
    href: first != null ? spacePath(slug, '/equipments/' + first.id) : spacePath(slug, '/equipments'),
  }
}
