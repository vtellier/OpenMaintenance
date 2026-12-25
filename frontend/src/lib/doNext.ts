import type { Task } from '@generated/api/models/Task'
import { mayBeOverdue } from '@/lib/mayBeOverdue'
import { byUrgency } from '@/lib/urgency'

// Do next (doc/gui/dashboard.md, "Do next"): the overdue tasks that are not
// set aside, in urgency order. The first three show as cards, the rest
// unfold as rows. Pages only render what these rules give.

/** How many of the overdue tasks show as cards, the rest unfolding as rows. */
export const DO_NEXT_CARDS = 3

type NextTask = Pick<Task, 'id' | 'name' | 'dueStatus' | 'urgency'> & { setAside?: unknown }

/**
 * The tasks of Do next: the overdue ones that are not set aside, most urgent
 * first (doc/data-model.md, "Ranking tasks by urgency"). A set-aside task
 * leaves Do next for Can't do yet; an incomplete one is not late, it may be.
 */
export function doNextTasks<T extends NextTask>(tasks: T[]): T[] {
  return tasks.filter(t => t.dueStatus === 'overdue' && t.setAside == null).sort(byUrgency)
}

/** The count on the right of Do next's title: "9 overdue", none when no task is late. */
export function overdueCountText(count: number): string {
  return count === 0 ? '' : `${count} overdue`
}

/** Whether some task may be overdue: incomplete, so the app cannot promise that nothing is late. A set-aside task still lacks its value. */
export function someMayBeOverdue(tasks: ReadonlyArray<Pick<Task, 'dueStatus'>>): boolean {
  return tasks.some(t => mayBeOverdue(t))
}

/**
 * What Do next says when no task is late (doc/gui/dashboard.md, "Do next").
 * When some task may be overdue, the app cannot promise more than that no
 * task is known to be late.
 */
export function doNextEmptyText(hasMayBeOverdue: boolean): string {
  return hasMayBeOverdue
    ? 'No task is known to be late.'
    : 'Nothing is late: you are up to date with every maintenance program. The next work is in the timeline below.'
}

/** The button under the cards that unfolds the other overdue tasks as rows, and folds them back. */
export function seeMoreText(rest: number, unfolded: boolean): string {
  return unfolded ? 'Show fewer' : `See ${rest} more overdue`
}
