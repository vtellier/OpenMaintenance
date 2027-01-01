import { i18n } from '@lingui/core'
import type { Task } from '@generated/api/models/Task'
import type { CalendarDate } from '@/lib/calendar-date'
import {
  daysLateOnText, daysLateText, dueNowSentence, dueNowText, dueTodaySentence, dueTodayText, expiredOnText, expiredText,
  expiresTodaySentence, expiresTodayText, hoursOverAtText, hoursOverText, noDateSentence, noDateText, stillDaysLateText,
  stillDueNowText, stillDueTodayText, stillExpiredText, stillExpiresTodayText, stillHoursOverText, totalHoursText,
} from '@/lib/dueText'
import { statusBadge } from '@/lib/equipmentGroups'
import type { MissingValue } from '@/lib/incomplete'
import { expiresOnDateText, expiresOnText, hoursLeftText, nextHoursText, nextOnText, spanOfDays } from '@/lib/durationText'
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
    return { color, short: statusBadge('incomplete').label, long: lacksSentences(task.missing) }
  }
  return status === 'overdue' ? overdueText(task, color, options) : aheadText(task, color, options)
}

type Lateness =
  | { kind: 'due-today' | 'expires-today' | 'due-now' }
  | { kind: 'days-late' | 'expired' | 'hours-over', amount: number }

// Overdue means the due point is reached: a positive amount cannot drive it.
function latenessOf(task: TimingInput): Lateness | null {
  if (task.dueTrigger === 'months' || task.dueTrigger === 'expiry') {
    const days = task.dueInDays
    if (days == null || days > 0) return null
    if (task.dueTrigger === 'months') return days === 0 ? { kind: 'due-today' } : { kind: 'days-late', amount: -days }
    return days === 0 ? { kind: 'expires-today' } : { kind: 'expired', amount: -days }
  }
  if (task.dueTrigger === 'hours' && task.dueInHours != null) {
    const hours = Math.round(task.dueInHours)
    if (hours > 0) return null
    return hours === 0 ? { kind: 'due-now' } : { kind: 'hours-over', amount: -hours }
  }
  return null
}

/** The text of an overdue task: how late it is, and when or at how many hours it was due. */
function overdueText(task: TimingInput, color: TimingColor, options: TimingOptions): TimingText | null {
  const late = latenessOf(task)
  if (late === null) return null
  const date = formatCalendarDate(task.nextDueDate, options.now, options.locale ?? detectLocale())
  switch (late.kind) {
    case 'due-today': return { color, short: dueTodayText(), long: dueTodaySentence() }
    case 'expires-today': return { color, short: expiresTodayText(), long: expiresTodaySentence() }
    case 'due-now': return { color, short: dueNowText(), long: dueNowSentence(task.nextDueHours, options.totalHours) }
    case 'days-late': {
      const short = daysLateText(late.amount)
      return { color, short, long: date ? daysLateOnText(late.amount, date) : short }
    }
    case 'expired': {
      const short = expiredText(late.amount)
      return { color, short, long: date ? expiredOnText(late.amount, date) : short }
    }
    case 'hours-over': {
      const short = hoursOverText(late.amount)
      const at = task.nextDueHours
      return { color, short, long: at == null ? short : hoursOverAtText(late.amount, at, options.totalHours) }
    }
  }
}

/** "Still 12 days late": how late a task just logged still is; null when the driving amount gives nothing. */
export function stillOverdueText(task: TimingInput): string | null {
  const late = latenessOf(task)
  if (late === null) return null
  switch (late.kind) {
    case 'due-today': return stillDueTodayText()
    case 'expires-today': return stillExpiresTodayText()
    case 'due-now': return stillDueNowText()
    case 'days-late': return stillDaysLateText(late.amount)
    case 'expired': return stillExpiredText(late.amount)
    case 'hours-over': return stillHoursOverText(late.amount)
  }
}

/** The text of a due soon or OK task: when it comes next, and how much time is left. */
function aheadText(task: TimingInput, color: TimingColor, options: TimingOptions): TimingText | null {
  // No driving trigger: a task counted in hours, done but never with a reading.
  if (task.dueTrigger == null) {
    return { color, short: noDateText(), long: noDateSentence() }
  }
  const date = formatCalendarDate(task.nextDueDate, options.now, options.locale ?? detectLocale())
  if (task.dueTrigger === 'months' || task.dueTrigger === 'expiry') {
    if (!date) return null
    const left = task.dueInDays == null ? null : spanOfDays(task.dueInDays)
    return task.dueTrigger === 'months'
      ? { color, short: date, long: nextOnText(date, left) }
      : { color, short: expiresOnDateText(date), long: expiresOnText(date, left) }
  }
  if (task.dueInHours == null) return null
  const left = Math.round(task.dueInHours)
  return { color, short: hoursLeftText(left), long: nextHoursText(left, task.nextDueHours, options.totalHours) }
}

/** Everything an incomplete task lacks, one sentence after the other. */
function lacksSentences(missing: Task['missing']): string {
  return (missing ?? []).map(lackSentence).join(' ')
}

function lackSentence(code: MissingValue): string {
  switch (code) {
    case 'expiry_date': return i18n._("It may have expired: the app doesn't know its expiry date.")
    case 'date_baseline': return i18n._("It may be overdue: the app doesn't know when it was last done.")
    case 'hours_reading': return i18n._("It may be overdue: the app doesn't know the hour meter's reading.")
  }
}

/** "480 h", in total hours and saying so on an equipment with a replacement; '' when unknown. */
export function atHours(nextDueHours: number | null | undefined, totalHours: boolean | undefined): string {
  if (nextDueHours == null) return ''
  return totalHours ? totalHoursText(nextDueHours) : formatHours(nextDueHours)
}
