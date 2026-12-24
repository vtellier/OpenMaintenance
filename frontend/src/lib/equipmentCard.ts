import { Equipment } from '@generated/api/models/Equipment'
import { Task } from '@generated/api/models/Task'
import { CalendarDate, formatCalendarDate } from '@/lib/calendar-date'
import { DecommissionableEquipment, isDecommissioned } from '@/lib/decommissioning'
import { dueTimingText } from '@/lib/dueTiming'
import { EquipmentStatus, equipmentStatus } from '@/lib/equipmentGroups'
import { interventionTaskLabel } from '@/lib/interventions'
import { isHoursVeryStale, Timestamp } from '@/lib/timestamp'
import { byUrgency } from '@/lib/urgency'

// What an equipment's card on the Equipments list says (doc/gui/equipments.md,
// "Card content"). Pages only render it.

type CardTask = Pick<Task, 'id' | 'name' | 'dueStatus' | 'missing' | 'urgency' | 'dueTrigger' | 'dueInDays' | 'dueInHours'>

/** The card's class: a decommissioned equipment's card is dimmed. */
export function cardClassName(eq: DecommissionableEquipment): string {
  return isDecommissioned(eq) ? 'equipment-card equipment-card--decommissioned' : 'equipment-card'
}

/**
 * The class of the card's "• updated …" text: emphasized once the reading is
 * very stale, never on a decommissioned equipment, whose hour-meter no
 * longer matters.
 */
export function cardHoursClassName(eq: DecommissionableEquipment & { hoursUpdatedAt?: Timestamp }): string {
  return !isDecommissioned(eq) && isHoursVeryStale(eq.hoursUpdatedAt) ? 'very-stale' : ''
}

/** The longest task name a card's status line shows whole, in characters. */
export const CARD_TASK_NAME_MAX = 30

/**
 * Crops a text to `maxLen` characters, adding '…' when it is cut. Counts
 * characters, not UTF-16 units, so an emoji is never split.
 */
export function cropText(s: string, maxLen = CARD_TASK_NAME_MAX): string {
  const chars = [...s]
  return chars.length > maxLen ? chars.slice(0, maxLen).join('') + '…' : s
}

/**
 * The tasks of each equipment, by equipment id, each in the order given. A
 * task with no equipment is filed under 0.
 */
export function tasksByEquipment<T extends { equipmentId?: number }>(tasks: T[]): Record<number, T[]> {
  const grouped: Record<number, T[]> = {}
  for (const t of tasks) {
    const eid = t.equipmentId ?? 0
    if (!grouped[eid]) grouped[eid] = []
    grouped[eid].push(t)
  }
  return grouped
}

/**
 * The card's "Last:" line, from its latest intervention
 * (latestEquipmentIntervention in interventions.ts): "Last: <task or exceptional label>, <date>",
 * or "No intervention yet". `tasks` are where the task's name is looked up.
 */
export function lastInterventionText(latest: { taskId?: number | null; exceptionalLabel?: string; date?: CalendarDate | null } | null, tasks: { id?: number; name?: string }[]): string {
  if (!latest) return 'No intervention yet'
  return 'Last: ' + interventionTaskLabel(latest, tasks) + ', ' + formatCalendarDate(latest.date)
}

export interface CardStatusLine {
  /** The badge, the equipment's worst status (equipmentStatus). */
  status: EquipmentStatus
  /** The text after the badge. */
  text: string
}

/**
 * The card's status line, given the equipment's tasks. Overdue or Due soon:
 * the one task with that status, its name cropped and its timing text
 * ("Oil change — 120 h over"), or, when several have it, their count and the
 * most urgent one's timing text ("3 overdue — most urgent 120 h over"; the
 * word table of the new look counts overdue tasks as "2 overdue",
 * doc/gui/design.md). OK: "All clear!". Incomplete: the one incomplete task
 * and what it lacks, or their count alone, or, with no incomplete task, the
 * equipment's own missing reading. None when the equipment has no status
 * (equipmentStatus). The timing text is left out when it is empty.
 */
export function cardStatusLine(tasks: CardTask[], equipment: Pick<Equipment, 'missing'>): CardStatusLine | null {
  const status = equipmentStatus(tasks, equipment)
  if (status == null) return null
  if (status === 'ok') return { status, text: 'All clear!' }
  const due = tasks.filter(t => t.dueStatus === status)
  if (due.length === 0) return { status, text: 'No hour meter reading' }
  if (due.length === 1) {
    const timing = dueTimingText(due[0])
    return { status, text: cropText(due[0].name || '') + (timing ? ' — ' + timing : '') }
  }
  if (status === 'incomplete') return { status, text: due.length + ' tasks' }
  const timing = dueTimingText([...due].sort(byUrgency)[0])
  const count = due.length + (status === 'overdue' ? ' overdue' : ' tasks')
  return { status, text: count + (timing ? ' — most urgent ' + timing : '') }
}
