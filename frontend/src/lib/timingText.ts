import type { Task } from '@generated/api/models/Task'
import type { CalendarDate } from '@/lib/calendar-date'
import { detectLocale, formatCalendarDate } from '@/lib/locale'
import type { Locale } from '@/lib/locale'
import { formatHours } from '@/lib/format'

// The timing texts of a task (doc/gui/dashboard.md, "Timing text"): how a
// task stands, in words, made from the due fields the API computes
// (due_status, due_trigger, due_in_days, due_in_hours), never guessed from a
// date. Two forms of the same text: the short one of the lists, and the long
// one of the task page. The interval text is taskRow's triggerText. Pages
// only render.

/** The color a timing text takes (doc/gui/dashboard.md, "Timing text"): late red, warning amber, muted grey. */
export type TimingColor = 'late' | 'warning' | 'muted'

export interface TimingText {
  color: TimingColor
  /** The short text of the lists. */
  short: string
  /** The long text of the task page. */
  long: string
}

/** The due fields a timing text reads; a task row gives them as they are. */
export interface TimingInput {
  dueStatus?: Task['dueStatus']
  dueTrigger?: Task['dueTrigger']
  dueInDays?: number | null
  dueInHours?: number | null
  missing?: Task['missing']
  nextDueDate?: CalendarDate | null
  nextDueHours?: number | null
}

export interface TimingOptions {
  /** The hours read in total hours, on an equipment with an hour-meter replacement: the text says so. */
  totalHours?: boolean
  /** The reader's now, for the year a date shows; today when absent. */
  now?: Date
  /** The locale for formatting; detected when absent. */
  locale?: Locale
}

// What an incomplete task lacks, in words (doc/gui/dashboard.md, "What a task
// lacks"), in the API's order of `missing`.
const LACKS_SENTENCE: Record<string, string> = {
  expiry_date: "It may have expired: the app doesn't know its expiry date.",
  date_baseline: "It may be overdue: the app doesn't know when it was last done.",
  hours_reading: "It may be overdue: the app doesn't know the hour meter's reading.",
}

/**
 * The timing text of a task, or null when it has no due status: its equipment
 * is decommissioned, and its tasks are never due. An overdue task reads how
 * late it is; an incomplete one names what it lacks; a due soon or OK one
 * reads when it comes next. A driving amount that is missing gives no text:
 * the app never invents one.
 */
export function timingText(task: TimingInput, options: TimingOptions = {}): TimingText | null {
  const status = task.dueStatus
  if (status == null) return null
  const color: TimingColor = status === 'overdue' ? 'late' : status === 'ok' ? 'muted' : 'warning'
  if (status === 'incomplete') {
    return { color, short: 'May be overdue', long: lacksSentences(task.missing) }
  }
  return status === 'overdue' ? overdueText(task, color, options) : aheadText(task, color, options)
}

/** The text of an overdue task: how late it is, and when or at how many hours it was due. */
function overdueText(task: TimingInput, color: TimingColor, options: TimingOptions): TimingText | null {
  const date = formatCalendarDate(task.nextDueDate, options.now, options.locale ?? detectLocale())
  if (task.dueTrigger === 'months' || task.dueTrigger === 'expiry') {
    const days = task.dueInDays
    // Overdue means the due date is reached: a positive amount cannot drive it.
    if (days == null || days > 0) return null
    if (task.dueTrigger === 'months') {
      if (days === 0) return { color, short: 'Due today', long: 'Due today.' }
      const late = countDays(-days) + ' late'
      return { color, short: late, long: date ? `${late}. It was due on ${date}.` : late }
    }
    if (days === 0) return { color, short: 'Expires today', long: 'Expires today.' }
    const expired = 'Expired ' + countDays(-days) + ' ago'
    return { color, short: expired, long: date ? `${expired}, on ${date}.` : expired }
  }
  if (task.dueTrigger === 'hours') {
    if (task.dueInHours == null) return null
    const hours = Math.round(task.dueInHours)
    if (hours > 0) return null
    const at = atHours(task.nextDueHours, options.totalHours)
    if (hours === 0) return { color, short: 'Due now', long: at ? `Due now, at ${at}.` : 'Due now.' }
    const over = formatHours(-hours) + ' over'
    return { color, short: over, long: at ? `${over}. It was due at ${at}.` : over }
  }
  return null
}

/** The text of a due soon or OK task: when it comes next, and how much time is left. */
function aheadText(task: TimingInput, color: TimingColor, options: TimingOptions): TimingText | null {
  // No driving trigger: a task counted in hours, done but never with a reading.
  if (task.dueTrigger == null) {
    return { color, short: 'No date yet', long: "No date yet: log it once with the hour meter's reading." }
  }
  const date = formatCalendarDate(task.nextDueDate, options.now, options.locale ?? detectLocale())
  if (task.dueTrigger === 'months' || task.dueTrigger === 'expiry') {
    if (!date) return null
    const left = task.dueInDays == null ? '' : ', ' + timeLeft(task.dueInDays)
    return task.dueTrigger === 'months'
      ? { color, short: date, long: `Next on ${date}${left}.` }
      : { color, short: 'Expires ' + date, long: `Expires on ${date}${left}.` }
  }
  if (task.dueInHours == null) return null
  const short = formatHours(Math.round(task.dueInHours)) + ' left'
  const at = atHours(task.nextDueHours, options.totalHours)
  return { color, short, long: at ? `Next at ${at}, ${short}.` : `Next ${short}.` }
}

/** Everything an incomplete task lacks, one sentence after the other. */
function lacksSentences(missing: Task['missing']): string {
  return (missing ?? []).map(code => LACKS_SENTENCE[code] ?? '').join(' ')
}

/** "480 h", in total hours and saying so on an equipment with a replacement; '' when unknown. */
export function atHours(nextDueHours: number | null | undefined, totalHours: boolean | undefined): string {
  if (nextDueHours == null) return ''
  return formatHours(nextDueHours) + (totalHours ? ' total' : '')
}

/** The time left: in days up to 60 days, then in months (doc/gui/design.md, "Dates and numbers"). */
function timeLeft(days: number): string {
  return days <= 60 ? 'in ' + countDays(days) : 'in ' + countMonths(days)
}

function countDays(days: number): string {
  return days === 1 ? '1 day' : days + ' days'
}

function countMonths(days: number): string {
  const months = Math.floor(days / 30)
  return months === 1 ? '1 month' : months + ' months'
}
