import { MONTH_ABBREVIATIONS, compareCalendarDates, formatCalendarDate } from '@/lib/calendar-date'
import type { CalendarDate } from '@/lib/calendar-date'
import { DO_NEXT_CARDS, doNextTasks } from '@/lib/doNext'
import { formatHours } from '@/lib/format'
import type { TaskRow } from '@/lib/rows'
import { timingText } from '@/lib/timingText'
import type { TimingColor } from '@/lib/timingText'
import { byUrgency } from '@/lib/urgency'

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

/** A task counted in hours with no date in the period, as a line under the timeline. */
export interface ComingUpHoursLine {
  id: number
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

/** What the timeline gives: its lines in order, its hour-meter lines, and its axis. */
export interface ComingUp {
  lines: ComingUpLine[]
  hoursLines: ComingUpHoursLine[]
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
 * the period — none, or one past it — is a line under the timeline. The axis runs from today to the period's end, or from
 * the oldest late due date, 75 days back at most.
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
  const metered: { task: ComingUpTask; line: ComingUpHoursLine }[] = []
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
            text: formatCalendarDate(until, now) + ', back on your list',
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
          ? formatCalendarDate(date, now) + ' or ' + formatHours(hours)
          : (timingText(task, { now })?.short ?? formatCalendarDate(date, now))
      dated.push({ date, line: { ...base, kind: 'due', dot: position(date), textAt: position(date), text, color } })
    } else if (hours != null) {
      // Counted in hours with no date in the period — no date, or one past
      // it: nobody knows when the hours will be reached, a line under the
      // timeline.
      metered.push({
        task,
        line: { id: task.id, text: `By hour meter: ${base.name} (${base.equipmentName}), ${formatHours(hours)} left`, color },
      })
    }
  }
  dated.sort((a, b) => compareCalendarDates(a.date, b.date) || a.line.name.localeCompare(b.line.name) || a.line.id - b.line.id)
  lines.push(...dated.map(d => d.line))
  metered.sort((a, b) => byUrgency(a.task, b.task))

  return {
    lines,
    hoursLines: metered.map(m => m.line),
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
  return MONTH_ABBREVIATIONS[Number(date.slice(5, 7)) - 1]
}

const MS_PER_DAY = 24 * 60 * 60 * 1000

/** Whole days from the epoch to a calendar date, counted at UTC midnight: no timezone shifts them. */
function dayNumber(date: CalendarDate): number {
  return Date.parse(date + 'T00:00:00Z') / MS_PER_DAY
}

function addDays(date: CalendarDate, days: number): CalendarDate {
  const d = new Date((dayNumber(date) + days) * MS_PER_DAY)
  return formatDay(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
}

function firstOfMonth(date: CalendarDate): CalendarDate {
  return formatDay(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, 1)
}

/**
 * A date plus calendar months, on the same day of the month, or the target
 * month's last day when that day does not exist there: Jan 31 + 1 month is
 * Feb 28, not Mar 3 — the backend's addMonths (doc/data-model.md, #80).
 */
function addMonths(date: CalendarDate, months: number): CalendarDate {
  const first = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + months, 1))
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  return formatDay(first.getUTCFullYear(), first.getUTCMonth(), Math.min(Number(date.slice(8, 10)), lastDay))
}

function formatDay(year: number, month: number, day: number): CalendarDate {
  return String(year).padStart(4, '0') + '-' + String(month + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0')
}

/** The reader's now for the date texts: today at local noon, the same calendar day in every timezone. */
function nowOf(today: CalendarDate): Date {
  return new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)), 12)
}

/**
 * The months the axis names (doc/gui/dashboard.md, "Coming up"): every one
 * while they do not touch, and past that only those far enough apart — a 1st
 * that falls days after the start would touch the start's month, so the
 * distance on the axis decides, not the month count. The start's month is
 * always named. The gap is a fraction of the axis: a label with its margin
 * is about 30 px wide, the track about 300 px on a phone (a 360 px screen)
 * and 560 px on a computer (from the 900 px breakpoint).
 */
export function namedAxisMonths(months: ComingUpAxis['months'], isPhone: boolean): ComingUpAxis['months'] {
  const minGap = isPhone ? 30 / 300 : 30 / 560
  const named: ComingUpAxis['months'] = []
  for (const month of months) {
    if (named.length === 0 || month.position - named[named.length - 1].position >= minGap) named.push(month)
  }
  return named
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
    ? `${line.name}, ${line.text}`
    : `${line.name} (${line.equipmentName}), ${line.text}`
}
