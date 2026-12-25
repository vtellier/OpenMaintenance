import type { Task } from '@generated/api/models/Task'
import { byUrgency } from '@/lib/urgency'

// The Tasks that may be overdue block of Home (doc/gui/dashboard.md, "Tasks
// that may be overdue"): the incomplete tasks, set aside included, and what
// the block says of what they lack. Pages only render what these rules give.

type IncompleteTask = Pick<Task, 'id' | 'name' | 'dueStatus' | 'missing' | 'urgency'>

/**
 * The block's tasks: the incomplete ones, most urgent first
 * (doc/data-model.md, "Ranking tasks by urgency"). A set-aside task stays:
 * what it lacks is a value, not the work. A task with no due status — a
 * decommissioned equipment's — is never incomplete.
 */
export function mayBeOverdueTasks<T extends IncompleteTask>(tasks: T[]): T[] {
  return tasks.filter(t => t.dueStatus === 'incomplete').sort(byUrgency)
}

/** The block's title: "1 task may be overdue", "3 tasks may be overdue". */
export function mayBeOverdueTitle(count: number): string {
  return count === 1 ? '1 task may be overdue' : `${count} tasks may be overdue`
}

/** How many of the block's tasks are named as links, the rest counting as "and N more". */
export const MAY_BE_OVERDUE_LINKS = 2

/**
 * What the block says is missing, over all its tasks (doc/gui/dashboard.md,
 * "Tasks that may be overdue"): the one kind they all lack, or a date or a
 * reading when more than one kind is missing.
 */
export function mayBeOverdueMissingText(tasks: readonly Pick<Task, 'missing'>[]): string {
  const codes = new Set(tasks.flatMap(t => t.missing ?? []))
  if (codes.size === 1) {
    switch ([...codes][0]) {
      case 'date_baseline':
        return "The app doesn't know when they were last done."
      case 'expiry_date':
        return "The app doesn't know their expiry date."
      case 'hours_reading':
        return "The app doesn't know the hour meter's reading."
    }
  }
  return 'The app needs a date or a reading to follow them.'
}
