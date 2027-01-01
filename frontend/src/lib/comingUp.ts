import { i18n } from '@lingui/core'
import { addDays, addMonths, compareCalendarDates, dayNumber, firstOfMonth, toApiDate } from '@/lib/calendar-date'
import type { CalendarDate } from '@/lib/calendar-date'
import { DO_NEXT_CARDS, doNextTasks } from '@/lib/doNext'
import { compareNames, formatCalendarDate, formatMonth } from '@/lib/locale'
import { dateOrHoursText } from '@/lib/dueText'
import { formatHours } from '@/lib/format'
import type { TaskRow } from '@/lib/rows'
import { timingText } from '@/lib/timingText'
import type { TimingColor } from '@/lib/timingText'

// The Coming up timeline of Home (doc/gui/dashboard.md, "Coming up"): a pure
// function from the tasks, the period and today to the lines, the late bars
// and the axis. Every position is a fraction of the axis, 0 at its start and
// 1 at its end; the page renders what this gives and decides no date itself.

/** The periods the timeline offers, in months from today. It starts on 3. */
export type ComingUpPeriod = 3 | 6 | 12

/** How far back the axis reaches for the late bars, 75 days at most. */
export const LATE_AXIS_MAX_DAYS = 75

/** A task as the timeline reads it: its due fields and set-aside, and its equipment's name. */
export type ComingUpTask = Pick<
  TaskRow,
  'id' | 'name' | 'dueStatus' | 'dueTrigger' | 'dueInDays' | 'dueInHours' | 'nextDueDate' | 'urgency' | 'setAside'
> & { equipmentName?: string }

export interface ComingUpOptions {
  /** How far ahead the timeline runs, in months from today. */
  period: ComingUpPeriod
  /** The user's own date, 'YYYY-MM-DD' (doc/data-model.md, "Today"). */
  today: CalendarDate
  /** Whether the late tasks of Do next show first, each with its bar. */
  showLate: boolean
  /** Whether Do next is unfolded: all its late tasks show, not only its first cards. */
  unfolded: boolean
}

/** One line of the timeline. */
export interface ComingUpLine {
  /** The task's id, to open its page. */
  id: number
  name: string
  equipmentName: string
  kind: 'late-bar' | 'late-dot' | 'due' | 'return'
  /** The dot's position on the axis; absent on a late bar, which ends at today. A return dot is hollow. */
  dot?: number
  /** A late task's bar, from its due date to today; a due date older than the axis start is cut at the edge. */
  bar?: { from: number; to: number }
  /** Where the line's text anchors on the axis: its dot, or the bar's end (today). */
  textAt: number
  text: string
  color: TimingColor
}

/** The axis: its range, today's position on it, and the months it names. */
export interface ComingUpAxis {
  start: CalendarDate
  end: CalendarDate
  /** Today's position on the axis, 0..1. */
  today: number
  /** The named months, each at its position on the axis, 0..1. */
  months: { label: string; position: number }[]
}

/** What the timeline gives: its lines in order and its axis. */
export interface ComingUp {
  lines: ComingUpLine[]
  axis: ComingUpAxis
}

/**
 * The Coming up timeline (doc/gui/dashboard.md, "Coming up"). The late tasks
 * Do next shows — its first cards, or all of them once unfolded — come first
 * when shown, each with a bar from its due date to
 * today — a dot on today for one overdue by its hours, which has no date, or
 * due today, whose bar would have no width —
 * then one line per task by date, a dot at its next due date, or a hollow one
 * at a set-aside task's return date. A task counted in hours with no date in
 * the period — none, or one past it — is neither on the timeline nor listed
 * under it: nobody knows when the hours will be reached, and it shows under
 * Home's Hour meters block instead (doc/gui/dashboard.md, "Coming up"). The
 * axis runs from today to the period's end, or from the oldest late due date,
 * 75 days back at most.
 */
export function comingUpTimeline(tasks: ComingUpTask[], options: ComingUpOptions): ComingUp {
  const { period, today, showLate, unfolded } = options
  const now = nowOf(today)
  const end = addMonths(today, period)
  // The late tasks Do next shows: its first cards, or all of them once unfolded.
  const overdue = showLate ? doNextTasks(tasks) : []
  const late = unfolded ? overdue : overdue.slice(0, DO_NEXT_CARDS)

  // The axis starts at the oldest due date of the late bars, 75 days back at
  // most, and at today otherwise; an older bar is cut at the edge.
  const dueDates = late.flatMap(t => (t.nextDueDate != null && t.nextDueDate <= today ? [t.nextDueDate] : []))
  let start = today
  if (dueDates.length > 0) {
    const oldest = dueDates.reduce((a, b) => (b < a ? b : a))
    const limit = addDays(today, -LATE_AXIS_MAX_DAYS)
    start = oldest > limit ? oldest : limit
  }
  const span = dayNumber(end) - dayNumber(start)
  const position = (date: CalendarDate) => (dayNumber(date) - dayNumber(start)) / span
  const todayAt = position(today)

  const lines: ComingUpLine[] = []
  // The late tasks first, in Do next's order (doc/data-model.md, "Ranking
  // tasks by urgency"): a bar from the due date to today, or a dot on today
  // for one overdue by its hours, which has no date, or due today, whose bar
  // would have no width.
  for (const task of late) {
    if (task.id == null) continue
    const timing = timingText(task, { now })
    if (timing == null) continue
    const base = {
      id: task.id,
      name: task.name ?? '',
      equipmentName: task.equipmentName ?? '',
      text: timing.short,
      color: timing.color,
      textAt: todayAt,
    }
    if (task.nextDueDate != null && task.nextDueDate < today) {
      lines.push({ ...base, kind: 'late-bar', bar: { from: Math.max(0, position(task.nextDueDate)), to: todayAt } })
    } else {
      lines.push({ ...base, kind: 'late-dot', dot: todayAt })
    }
  }

  // The dated lines, by date: a dot at the next due date, or a hollow one at
  // a set-aside task's return date and none at its due date. Overdue,
  // incomplete and dateless tasks are not on the timeline, nor is a set-aside
  // task without a return date; a task of a decommissioned equipment has no
  // due status and is never on Home.
  const dated: { date: CalendarDate; line: ComingUpLine }[] = []
  for (const task of tasks) {
    if (task.id == null || task.dueStatus == null) continue
    const base = { id: task.id, name: task.name ?? '', equipmentName: task.equipmentName ?? '' }
    if (task.setAside != null) {
      const until = task.setAside.until
      if (until != null && today < until && until <= end) {
        dated.push({
          date: until,
          line: {
            ...base,
            kind: 'return',
            dot: position(until),
            textAt: position(until),
            text: i18n._('{date}, back on your list', { date: formatCalendarDate(until, now) }),
            color: 'muted',
          },
        })
      }
      continue
    }
    if (task.dueStatus === 'overdue' || task.dueStatus === 'incomplete') continue
    const color: TimingColor = task.dueStatus === 'due_soon' ? 'warning' : 'muted'
    const date = task.nextDueDate
    const hours = task.dueInHours
    if (date != null && today < date && date <= end) {
      // Counted in both: its dot, and its hours on the same line.
      const text =
        hours != null
          ? dateOrHoursText(formatCalendarDate(date, now), formatHours(hours))
          : (timingText(task, { now })?.short ?? formatCalendarDate(date, now))
      dated.push({ date, line: { ...base, kind: 'due', dot: position(date), textAt: position(date), text, color } })
    }
    // Counted in hours with no date in the period — no date, or one past it:
    // nobody knows when the hours will be reached, so the task is neither on
    // the timeline nor listed under it; it shows under Home's Hour meters
    // block instead (doc/gui/dashboard.md, "Coming up").
  }
  dated.sort((a, b) => compareCalendarDates(a.date, b.date) || compareNames(a.line.name, b.line.name) || a.line.id - b.line.id)
  lines.push(...dated.map(d => d.line))

  return {
    lines,
    axis: { start, end, today: todayAt, months: axisMonths(start, end, position) },
  }
}

/** The months the axis names: the start's month at the start, then every 1st before the end. */
function axisMonths(
  start: CalendarDate,
  end: CalendarDate,
  position: (date: CalendarDate) => number,
): { label: string; position: number }[] {
  const months = [{ label: monthLabel(start), position: position(start) }]
  for (let first = addMonths(firstOfMonth(start), 1); first < end; first = addMonths(first, 1)) {
    months.push({ label: monthLabel(first), position: position(first) })
  }
  return months
}

function monthLabel(date: CalendarDate): string {
  return formatMonth(toApiDate(date))
}

/** The reader's now for the date texts: today at local noon, the same calendar day in every timezone. */
function nowOf(today: CalendarDate): Date {
  return new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)), 12)
}

/**
 * The months the axis names (doc/gui/dashboard.md, "Coming up"): every one
 * while they do not touch, and past that an even thinning — every second or
 * third — so that no month is skipped between two named ones unless all are
 * thinned out evenly. When the start's month would touch the next, it is
 * never named, thinned or not: the names start at the next month, and the
 * even thinning applies from there. Among the even thinnings whose named
 * months sit far enough apart, the one naming the most months wins, then the
 * one starting at the earliest month; when the start's month does not touch
 * the next, nothing changes — a tie still goes to one that keeps the start's
 * month, then to the smaller stride, then to the smaller first index. The gap
 * is a fraction of the axis: a label with its margin is about 30 px wide, the
 * track about 300 px on a phone (a 360 px screen) and 560 px on a computer
 * (from the 900 px breakpoint).
 */
export function namedAxisMonths(months: ComingUpAxis['months'], isPhone: boolean): ComingUpAxis['months'] {
  const minGap = isPhone ? 30 / 300 : 30 / 560
  const count = months.length
  if (count === 0) return []
  // The start's month would touch the next one: it is never named (issue #361).
  const startTouches = count > 1 && months[1].position - months[0].position < minGap
  const firstMin = startTouches ? 1 : 0
  // Every even thinning of the list is considered: the named indices are an
  // arithmetic progression — a first index and a stride — so no month is
  // skipped between two named ones unless all are thinned out evenly. Among
  // the thinnings whose named months sit at least minGap apart, the best names
  // the most months, then starts at the earliest month; when the start's month
  // does not touch the next, a tie still goes to one that keeps it, then to
  // the smaller stride, then to the smaller first index. A single named month
  // always fits, so a best thinning is never missing.
  const better = (key: number[], bestKey: number[]) =>
    key[0] !== bestKey[0] ? key[0] < bestKey[0]
    : key[1] !== bestKey[1] ? key[1] < bestKey[1]
    : key[2] !== bestKey[2] ? key[2] < bestKey[2]
    : key[3] < bestKey[3]
  let best: number[] = [firstMin]
  let bestKey = [0, 0, 0, 0]
  for (let first = firstMin; first < count; first++) {
    for (let stride = 1; stride <= count; stride++) {
      const indices: number[] = []
      for (let index = first; index < count; index += stride) indices.push(index)
      const apart = indices.every(
        (index, j) => j === 0 || months[index].position - months[indices[j - 1]].position >= minGap,
      )
      if (!apart) continue
      const keepsStart = first === 0
      const key = startTouches
        ? [-indices.length, first, indices.length > 1 ? stride : count, first]
        : [-indices.length, keepsStart ? 0 : 1, indices.length > 1 ? stride : count, first]
      if (better(key, bestKey)) {
        best = indices
        bestKey = key
      }
    }
  }
  return best.map(index => months[index])
}

/**
 * Where a line's text sits relative to its mark: left of it near the right
 * edge, so it is never cut, right of it elsewhere (doc/gui/dashboard.md,
 * "Coming up"; the approved prototype).
 */
export function textSideOf(textAt: number): 'left' | 'right' {
  return textAt > 0.62 ? 'left' : 'right'
}

/** A line as a screen reader hears it: the task, its equipment and its text. */
export function comingUpLineLabel(line: ComingUpLine): string {
  return line.equipmentName === ''
    ? i18n._('{name}, {text}', { name: line.name, text: line.text })
    : i18n._('{name} ({equipment}), {text}', { name: line.name, equipment: line.equipmentName, text: line.text })
}
