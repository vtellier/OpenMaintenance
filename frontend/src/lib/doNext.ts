import { i18n } from '@lingui/core'
import { lateCountText, seeMoreOverdueText, showFewerText } from '@/lib/dueText'
import { counted } from '@/lib/durationText'
import type { Task } from '@generated/api/models/Task'
import { mayBeOverdue } from '@/lib/mayBeOverdue'
import { formatNumber } from '@/lib/locale'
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
  return count === 0 ? '' : lateCountText(count)
}

/** Whether some task may be overdue: incomplete, so the app cannot promise that nothing is late. A set-aside task still lacks its value. */
export function someMayBeOverdue(tasks: ReadonlyArray<Pick<Task, 'dueStatus'>>): boolean {
  return tasks.some(t => mayBeOverdue(t))
}

/**
 * The three counts that decide what Do next says when it has no card
 * (doc/gui/dashboard.md, "Do next"), over the tasks Home already uses.
 */
export interface DoNextEmptyCounts {
  /** At least one incomplete task, set aside or not: the app cannot promise that nothing is late. */
  mayBeOverdue: boolean
  /** Set aside and overdue. */
  lateAside: number
  /** Set aside, whatever their due status. */
  allAside: number
}

type CountedTask = Pick<Task, 'dueStatus'> & { setAside?: unknown }

/** The counts of Do next's messages when it has no card. */
export function doNextEmptyCounts(tasks: ReadonlyArray<CountedTask>): DoNextEmptyCounts {
  return {
    mayBeOverdue: someMayBeOverdue(tasks),
    lateAside: tasks.filter(t => t.setAside != null && t.dueStatus === 'overdue').length,
    allAside: tasks.filter(t => t.setAside != null).length,
  }
}

/**
 * The first message of Do next when it has no card: a congratulations with
 * its title when nothing may be overdue, a plain line otherwise (the app
 * cannot promise more than that no task is known to be late).
 */
export type DoNextFirstMessage =
  | { kind: 'green'; title: string; text: string }
  | { kind: 'plain'; text: string }

/** The info message under the first: what is set aside, and the link to it. */
export interface DoNextInfoMessage {
  text: string
  /** "See them", "See it" for one. */
  link: string
}

/**
 * What Do next says when it has no card (doc/gui/dashboard.md, "Do next"):
 * the first message, then the info message when at least one task is set
 * aside, in all four cases of the first.
 */
export function doNextEmptyMessages(counts: DoNextEmptyCounts): {
  first: DoNextFirstMessage
  info: DoNextInfoMessage | null
} {
  const { mayBeOverdue, lateAside, allAside } = counts
  const first: DoNextFirstMessage = mayBeOverdue
    ? {
        kind: 'plain',
        text: lateAside === 0 ? i18n._('No task is known to be late.') : i18n._('No other task is known to be late.'),
      }
    : {
        kind: 'green',
        title: i18n._('Well done!'),
        text: lateAside === 0
          ? i18n._('Nothing is late: you are up to date with every maintenance program.')
          : i18n._('Every late task you can do now is done.'),
      }
  return { first, info: allAside === 0 ? null : setAsideInfo(allAside, lateAside) }
}

/** The info message: the tasks set aside, the late ones among them, and the link to the Can't do yet page. */
function setAsideInfo(allAside: number, lateAside: number): DoNextInfoMessage {
  const link = allAside === 1 ? i18n._('See it') : i18n._('See them')
  if (lateAside === 0) {
    return {
      link,
      text: i18n._(
        '{count, plural, one {{amount} task is set aside until you have what it needs.} other {{amount} tasks are set aside until you have what they need.}}',
        counted(allAside),
      ),
    }
  }
  if (lateAside === allAside) {
    return {
      link,
      text: i18n._(
        '{count, plural, one {{amount} late task is set aside until you have what it needs.} other {{amount} late tasks are set aside until you have what they need.}}',
        counted(allAside),
      ),
    }
  }
  return {
    link,
    text: i18n._(
      '{count, plural, one {{amount} task is set aside until you have what it needs, {lateAmount} of them late.} other {{amount} tasks are set aside until you have what they need, {lateAmount} of them late.}}',
      counted(allAside, { lateAmount: formatNumber(lateAside) }),
    ),
  }
}

/** The button under the cards that unfolds the other overdue tasks as rows, and folds them back. */
export function seeMoreText(rest: number, unfolded: boolean): string {
  return unfolded ? showFewerText() : seeMoreOverdueText(rest)
}
