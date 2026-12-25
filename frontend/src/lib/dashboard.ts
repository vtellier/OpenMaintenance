import { Task } from '@generated/api/models/Task'
import { dueTimingText } from '@/lib/dueTiming'
import { statusBadge } from '@/lib/equipmentGroups'
import { byUrgency } from '@/lib/urgency'

// The Dashboard's list of due tasks (doc/gui/dashboard.md): one block per
// equipment, holding its due tasks. Pages only render the blocks.

type DueTask = Pick<Task, 'id' | 'name' | 'dueStatus' | 'urgency' | 'equipmentId'>

export interface DueTaskBlock<T extends DueTask> {
  equipmentId: number
  /** Its due tasks, most urgent first. Never empty. */
  tasks: T[]
}

/** Whether the Dashboard lists the task: it is overdue, incomplete or due soon. */
export function isDue(task: Pick<Task, 'dueStatus'>): boolean {
  return task.dueStatus === 'overdue' || task.dueStatus === 'incomplete' || task.dueStatus === 'due_soon'
}

/**
 * The tasks the equipment blocks below Do next hold: the due-soon ones — Do
 * next holds the overdue ones, the Tasks that may be overdue block the
 * incomplete ones (doc/gui/dashboard.md). A task with no due status is never
 * due.
 */
export function blockTasks<T extends DueTask>(tasks: T[]): T[] {
  return tasks.filter(t => t.dueStatus === 'due_soon')
}

/**
 * The Dashboard's blocks: the due tasks grouped by equipment, each block's
 * tasks in urgency order (urgency.ts), and the blocks in the order of their
 * most urgent task. A task with no equipment is left out. An equipment with
 * no due task has no block.
 */
export function dueTaskBlocks<T extends DueTask>(tasks: T[]): DueTaskBlock<T>[] {
  const byEquipment = new Map<number, T[]>()
  for (const task of tasks) {
    if (!isDue(task) || task.equipmentId == null) continue
    const list = byEquipment.get(task.equipmentId)
    if (list) list.push(task)
    else byEquipment.set(task.equipmentId, [task])
  }
  const blocks = [...byEquipment].map(([equipmentId, list]) => ({ equipmentId, tasks: list.sort(byUrgency) }))
  return blocks.sort((a, b) => byUrgency(a.tasks[0], b.tasks[0]))
}

/**
 * A due task's urgency, under its name: the indicator's class (red when
 * overdue, blue-grey when incomplete, amber when due soon) and its text. An
 * overdue task reads its timing text alone ("15 days late"), the word table of
 * the new look replacing "Overdue — 15d ago" (doc/gui/design.md); the others
 * read the status label and the timing text (dueTiming.ts): "Due soon — in 80 h",
 * "May be overdue — no expiry date". The class and the label are the status
 * badge's (equipmentGroups.ts). Call only when isDue.
 */
export function dueLine(task: Pick<Task, 'dueStatus' | 'missing' | 'dueTrigger' | 'dueInDays' | 'dueInHours'>): { className: string; text: string } {
  const badge = statusBadge(task.dueStatus ?? 'due_soon')
  const timing = dueTimingText(task)
  return {
    className: badge.className,
    text: task.dueStatus === 'overdue' ? timing : badge.label + ' — ' + timing,
  }
}
