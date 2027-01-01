import { Task } from '@generated/api/models/Task'
import { dueSoonLineText, mayBeOverdueLineText } from '@/lib/dueText'
import { dueTimingText } from '@/lib/dueTiming'
import { statusBadge } from '@/lib/equipmentGroups'

// The Dashboard's due-task rules shared with other screens (doc/gui/
// dashboard.md): whether a task is due, and the line a due task reads under
// its name. Pages only render them.

/**
 * Whether the Dashboard lists the task: it is overdue, incomplete or due soon.
 */
export function isDue(task: Pick<Task, 'dueStatus'>): boolean {
  return task.dueStatus === 'overdue' || task.dueStatus === 'incomplete' || task.dueStatus === 'due_soon'
}

/**
 * A due task's urgency, under its name: the indicator's class (red when
 * overdue, blue-grey when incomplete, amber when due soon) and its text. An
 * overdue task reads its timing text alone ("15 days late"), the word table of
 * the new look replacing "Overdue — 15d ago" (doc/gui/design.md); the others
 * read the status and the timing text (dueTiming.ts): "Due soon — in 80 h",
 * "May be overdue — no expiry date". The class is the status badge's
 * (equipmentGroups.ts). Call only when isDue.
 */
export function dueLine(task: Pick<Task, 'dueStatus' | 'missing' | 'dueTrigger' | 'dueInDays' | 'dueInHours'>): { className: string; text: string } {
  const badge = statusBadge(task.dueStatus ?? 'due_soon')
  const timing = dueTimingText(task)
  return { className: badge.className, text: dueLineText(task.dueStatus, timing) }
}

function dueLineText(status: Task['dueStatus'], timing: string): string {
  if (status === 'overdue') return timing
  return status === 'incomplete' ? mayBeOverdueLineText(timing) : dueSoonLineText(timing)
}
