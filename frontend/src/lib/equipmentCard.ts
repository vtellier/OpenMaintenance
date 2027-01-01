import { i18n } from '@lingui/core'
import type { Equipment } from '@generated/api/models/Equipment'
import type { Task } from '@generated/api/models/Task'
import type { CalendarDate } from '@/lib/calendar-date'
import { formatCalendarDate } from '@/lib/locale'
import type { DecommissionableEquipment } from '@/lib/decommissioning'
import { isDecommissioned, outOfServiceSinceText } from '@/lib/decommissioning'
import { counted } from '@/lib/durationText'
import { mayBeOverdueCountText, nothingLateText, lateCountText } from '@/lib/dueText'
import { expiresOnDateText, hoursLeftText, nextOnDateText } from '@/lib/durationText'
import { statusBadge } from '@/lib/equipmentGroups'
import { lacksReading, noReadingText } from '@/lib/incomplete'
import type { SetAsideReason } from '@/lib/setAside'
import { setAsideSectionHeading } from '@/lib/setAside'
import { byUrgency } from '@/lib/urgency'

// The one line of an equipment's card on the Equipments list, and the worst
// line of a group's section header (doc/gui/equipments.md, "Card" and
// "Section header"; doc/data-model.md, "Equipment status"). Pages only
// render them.

/** What the card's line reads of a task; a task row gives its fields as they are. */
export type CardTask = Pick<Task, 'id' | 'name' | 'dueStatus' | 'dueTrigger' | 'dueInDays' | 'dueInHours' | 'urgency'> & {
  nextDueDate?: CalendarDate | null
  setAside?: { reason: SetAsideReason } | null
}

/** What the card's line reads of an equipment. */
export type CardEquipment = Pick<Equipment, 'missing'> & DecommissionableEquipment

/** The color a line takes (doc/gui/dashboard.md, "Timing text"): late red, warning amber, muted grey. */
export type CardLineColor = 'late' | 'warning' | 'muted'

export interface CardLine {
  text: string
  color: CardLineColor
}

/**
 * The card's one line on how the equipment stands, the first case of the
 * spec's table that applies (doc/gui/equipments.md, "Card"): out of service,
 * then the overdue tasks not set aside, the incomplete tasks (set aside or
 * not: setting a task aside does not hide what it lacks), the equipment's own
 * missing reading, the most urgent due-soon task's timing text, what the
 * set-aside tasks need, and finally Nothing late or No maintenance program
 * yet. A set-aside task counts only when it is incomplete
 * (doc/data-model.md, "Equipment status").
 */
export function cardStatusLine(tasks: CardTask[], equipment: CardEquipment, now: Date = new Date()): CardLine {
  if (isDecommissioned(equipment)) {
    return { text: outOfServiceSinceText(equipment, now), color: 'muted' }
  }
  const overdue = tasks.filter(t => t.dueStatus === 'overdue' && t.setAside == null)
  if (overdue.length > 0) return { text: lateCountText(overdue.length), color: 'late' }
  const incomplete = tasks.filter(t => t.dueStatus === 'incomplete')
  if (incomplete.length > 0) return { text: mayBeOverdueCountText(incomplete.length), color: 'warning' }
  if (lacksReading(equipment)) return { text: noReadingText(), color: 'warning' }
  const dueSoon = tasks.filter(t => t.dueStatus === 'due_soon' && t.setAside == null)
  if (dueSoon.length > 0) {
    return { text: cardDueSoonText([...dueSoon].sort(byUrgency)[0], now), color: 'warning' }
  }
  const aside = tasks.filter(t => t.setAside != null)
  if (aside.length > 0) {
    const reasons = new Set(aside.map(t => t.setAside!.reason))
    return reasons.size === 1
      ? { text: setAsideSectionHeading(aside[0].setAside!.reason), color: 'muted' }
      : {
          text: i18n._('{count, plural, one {{amount} set aside} other {{amount} set aside}}', counted(aside.length)),
          color: 'muted',
        }
  }
  if (tasks.length > 0) return { text: nothingLateText(), color: 'muted' }
  return { text: i18n._('No maintenance program yet'), color: 'muted' }
}

/**
 * The timing text of a due-soon task on a card (doc/gui/equipments.md,
 * "Card"; doc/gui/dashboard.md, "Timing text"): "Next on 15 Jan" by months,
 * "118 h left" by hours, "Expires 15 Jan" by expiry, read from the trigger
 * and amount the API computes, never guessed from a date. "Due soon" when
 * the driving amount is missing: the app never invents one.
 */
export function cardDueSoonText(task: CardTask, now: Date = new Date()): string {
  if (task.dueTrigger === 'months' || task.dueTrigger === 'expiry') {
    const date = formatCalendarDate(task.nextDueDate, now)
    if (!date) return statusBadge('due_soon').label
    return task.dueTrigger === 'months' ? nextOnDateText(date) : expiresOnDateText(date)
  }
  if (task.dueTrigger === 'hours' && task.dueInHours != null) {
    return hoursLeftText(task.dueInHours)
  }
  return statusBadge('due_soon').label
}

/** A card of a group's section, for the header's worst line. */
export interface GroupCard {
  tasks: CardTask[]
  equipment: CardEquipment
}

/**
 * The worst line among a section's cards, in the order of the card's table
 * (doc/gui/equipments.md, "Section header"): the overdue tasks of all its
 * cards ("3 overdue"), their incomplete tasks ("1 may be overdue"), a missing
 * reading ("No reading yet"), or a due-soon task ("Due soon"). None when all
 * is well, so a collapsed group never hides an equipment that needs
 * attention. An out-of-service card's own line is its out-of-service date,
 * which the header never shows: it adds nothing.
 */
export function groupHeaderLine(cards: GroupCard[]): CardLine | null {
  const inService = cards.filter(c => !isDecommissioned(c.equipment))
  const tasks = inService.flatMap(c => c.tasks)
  const overdue = tasks.filter(t => t.dueStatus === 'overdue' && t.setAside == null).length
  if (overdue > 0) return { text: lateCountText(overdue), color: 'late' }
  const incomplete = tasks.filter(t => t.dueStatus === 'incomplete').length
  if (incomplete > 0) return { text: mayBeOverdueCountText(incomplete), color: 'warning' }
  if (inService.some(c => lacksReading(c.equipment))) {
    return { text: noReadingText(), color: 'warning' }
  }
  if (tasks.some(t => t.dueStatus === 'due_soon' && t.setAside == null)) {
    return { text: statusBadge('due_soon').label, color: 'warning' }
  }
  return null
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
