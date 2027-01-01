import { i18n } from '@lingui/core'
import { isDecommissioned } from '@/lib/decommissioning'
import { tasksByEquipment } from '@/lib/equipmentCard'
import { lacksReading } from '@/lib/incomplete'
import type { EquipmentRow, TaskRow } from '@/lib/rows'
import { compareNames, formatNumber } from '@/lib/locale'

// Home's Equipment section (doc/gui/dashboard.md, "Equipment"; doc/data-model.md,
// "Equipment status"): the equipments in service with the worst status first,
// then by name, as cards. Pages only render what these rules give.

/** How many equipment cards Home shows: 4 on a phone, 5 on a computer (doc/gui/dashboard.md, "Equipment"). */
export const HOME_EQUIPMENT_CARDS_PHONE = 4
export const HOME_EQUIPMENT_CARDS_COMPUTER = 5

/**
 * The "See all N" link of the section's header (doc/gui/dashboard.md,
 * "Equipment"): N counts the equipments in service, the ones Home's cards
 * and the Equipments list show by default, never the out-of-service ones
 * both hide (doc/gui/equipments.md, "Equipments list").
 */
export function seeAllText(equipments: EquipmentRow[]): string {
  const count = equipments.filter(e => !isDecommissioned(e)).length
  return i18n._('See all {count}', { count: formatNumber(count) })
}

// The rank of a status, worst first (doc/data-model.md, "Equipment status":
// overdue, incomplete, due soon, OK). An equipment with no status has none,
// the best rank.
const STATUS_RANK: Record<string, number> = { overdue: 0, incomplete: 1, due_soon: 2, ok: 3 }
const NO_STATUS_RANK = 4

/**
 * The rank of an equipment's status, worst first: the worst of its tasks'
 * statuses — a set-aside task counts only when it is incomplete — and
 * incomplete when the equipment itself lacks a value
 * (doc/data-model.md, "Equipment status"). An equipment with no task and
 * nothing missing has none. A task with no due status, as a decommissioned
 * equipment's tasks have, counts for nothing.
 */
export function equipmentStatusRank(equipment: EquipmentRow, tasks: TaskRow[]): number {
  let rank = NO_STATUS_RANK
  for (const task of tasks) {
    if (task.dueStatus == null) continue
    if (task.setAside != null && task.dueStatus !== 'incomplete') continue
    rank = Math.min(rank, STATUS_RANK[task.dueStatus] ?? NO_STATUS_RANK)
  }
  if (lacksReading(equipment)) rank = Math.min(rank, STATUS_RANK.incomplete)
  return rank
}

/**
 * The equipment cards of Home's Equipment section: the equipments in
 * service, worst status first, then by name, at most `limit`
 * (doc/gui/dashboard.md, "Equipment"). A decommissioned equipment is never
 * on Home. The list given is not reordered.
 */
export function homeEquipmentCards(equipments: EquipmentRow[], tasks: TaskRow[], limit: number): EquipmentRow[] {
  const byEquipment = tasksByEquipment(tasks)
  const rank = (e: EquipmentRow) => equipmentStatusRank(e, byEquipment[e.id ?? 0] ?? [])
  return equipments
    .filter(e => !isDecommissioned(e))
    .sort((a, b) => rank(a) - rank(b) || compareNames(a.name, b.name) || (a.id ?? 0) - (b.id ?? 0))
    .slice(0, limit)
}
