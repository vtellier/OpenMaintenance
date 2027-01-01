import { i18n } from '@lingui/core'
import { Equipment } from '@generated/api/models/Equipment'
import { Group } from '@generated/api/models/Group'
import { DecommissionableEquipment, isDecommissioned } from '@/lib/decommissioning'
import { shownIcon } from '@/lib/equipmentForm'
import { belongsTo, interventionOwner } from '@/lib/interventions'

// Groups organise the Equipments list (doc/data-model.md, "Group";
// doc/gui/equipments.md, "Layout"). This module holds the rules the list
// applies to them, so pages only render.

export const DEFAULT_GROUP_ICON = '🗂️'

/** A group as a picker lists it: its icon (the default when it has none), a space, its name. */
export function groupOptionLabel(group: Pick<Group, 'icon' | 'name'>): string {
  return shownIcon(group.icon, DEFAULT_GROUP_ICON) + ' ' + group.name
}

type NamedGroup = Pick<Group, 'id' | 'name'>
type GroupedEquipment = Pick<Equipment, 'id' | 'name' | 'groupId'> & DecommissionableEquipment

export type ListEntry<G extends NamedGroup, E extends GroupedEquipment> =
  // hidden: how many of its equipments are decommissioned and not shown.
  | { kind: 'group'; group: G; equipments: E[]; hidden: number }
  | { kind: 'equipment'; equipment: E }

export interface ListOptions {
  /** "Show decommissioned" is checked: list them too. */
  showDecommissioned?: boolean
}

// equipmentList arranges the Equipments list: the equipments with no group
// first, as top-level cards, then one section per group holding its
// equipments. Each of the two is sorted alphabetically by name, ignoring
// case; same-named equipments keep their creation order (id). The equipments
// of a section are sorted the same way. An equipment whose group is unknown
// is shown ungrouped. Decommissioned equipments are left out unless
// showDecommissioned; a section counts the ones it leaves out.
// (doc/gui/equipments.md, "Equipments list"; issue #357.)
export function equipmentList<G extends NamedGroup, E extends GroupedEquipment>(groups: G[], equipments: E[], options: ListOptions = {}): ListEntry<G, E>[] {
  const sections = new Map<number, { kind: 'group'; group: G; equipments: E[]; hidden: number }>()
  for (const group of groups) {
    if (group.id != null) sections.set(group.id, { kind: 'group', group, equipments: [], hidden: 0 })
  }

  const ungrouped: E[] = []
  for (const equipment of equipments) {
    const section = equipment.groupId != null ? sections.get(equipment.groupId) : undefined
    if (isDecommissioned(equipment) && !options.showDecommissioned) {
      if (section) section.hidden++
    } else if (section) section.equipments.push(equipment)
    else ungrouped.push(equipment)
  }

  for (const section of sections.values()) section.equipments.sort(byName)
  ungrouped.sort(byName)
  const entries: ListEntry<G, E>[] = ungrouped.map(equipment => ({ kind: 'equipment' as const, equipment }))
  entries.push(...[...sections.values()].sort((a, b) => byName(a.group, b.group)))
  return entries
}

/**
 * A block of the rendered list: a group's section, or the run of ungrouped
 * cards at the top, which share one grid.
 */
export type ListBlock<G extends NamedGroup, E extends GroupedEquipment> =
  | { kind: 'group'; group: G; equipments: E[]; hidden: number }
  | { kind: 'cards'; equipments: E[] }

/** The list's entries (equipmentList) as the blocks it renders, in the same order. */
export function listBlocks<G extends NamedGroup, E extends GroupedEquipment>(entries: ListEntry<G, E>[]): ListBlock<G, E>[] {
  const blocks: ListBlock<G, E>[] = []
  for (const entry of entries) {
    if (entry.kind === 'group') {
      blocks.push(entry)
      continue
    }
    const last = blocks[blocks.length - 1]
    if (last?.kind === 'cards') last.equipments.push(entry.equipment)
    else blocks.push({ kind: 'cards', equipments: [entry.equipment] })
  }
  return blocks
}

/**
 * What an expanded section with no card shows: its equipments are all
 * decommissioned and hidden (`hidden` of them), or it has none.
 */
export function emptyGroupText(hidden: number): string {
  return hidden > 0 ? 'All the equipment of this group is out of service.' : 'No equipment in this group.'
}

// byName orders groups or equipments alphabetically, ignoring case, then by
// id: the order of the Equipments list, also used by the pickers.
export function byName(a: { id?: number; name?: string }, b: { id?: number; name?: string }): number {
  return compareNames(a.name, b.name) || (a.id ?? 0) - (b.id ?? 0)
}

// compareNames orders names alphabetically, ignoring case.
function compareNames(a: string | undefined, b: string | undefined): number {
  return (a ?? '').localeCompare(b ?? '', undefined, { sensitivity: 'accent' })
}

export type EquipmentStatus = 'overdue' | 'incomplete' | 'due_soon' | 'ok'

const STATUS_CLASSES: Record<EquipmentStatus, string> = {
  overdue: 'due-indicator due-indicator--overdue',
  incomplete: 'due-indicator due-indicator--incomplete',
  due_soon: 'due-indicator due-indicator--due-soon',
  ok: 'due-indicator due-indicator--ok',
}

function statusLabel(status: EquipmentStatus): string {
  switch (status) {
    case 'overdue': return i18n._('Overdue')
    case 'incomplete': return i18n._('May be overdue')
    case 'due_soon': return i18n._('Due soon')
    case 'ok': return i18n._('OK')
  }
}

/** The badge a task's status shows on its row: its label and its class (its color). */
export function statusBadge(status: EquipmentStatus): { label: string; className: string } {
  return { label: statusLabel(status), className: STATUS_CLASSES[status] }
}

// A History equipment filter: one equipment, or every equipment of a group.
export type HistoryFilter = { equipmentId: number } | { groupId: number } | null

type FilteredIntervention = { taskId?: number | null; equipmentId?: number | null }

// interventionsFor keeps the interventions the History filter selects. A group
// selects the equipments in it now: group membership is not recorded on
// interventions. A standard intervention belongs to its task's equipment, an
// exceptional one to its own equipment.
export function interventionsFor<I extends FilteredIntervention>(
  interventions: I[],
  filter: HistoryFilter,
  equipments: Pick<Equipment, 'id' | 'groupId'>[],
  tasks: { id?: number; equipmentId?: number }[],
): I[] {
  if (filter == null) return interventions
  const equipmentIds = 'groupId' in filter
    ? equipments.filter(eq => eq.groupId === filter.groupId).map(eq => eq.id)
    : [filter.equipmentId]
  const selected = new Set(equipmentIds)
  const owner = interventionOwner(equipmentIds, tasks.filter(t => selected.has(t.equipmentId)))
  return interventions.filter(inv => belongsTo(inv, owner))
}
