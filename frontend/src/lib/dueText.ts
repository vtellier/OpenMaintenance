import { i18n } from '@lingui/core'
import { counted } from '@/lib/durationText'
import { formatHours } from '@/lib/format'

export function daysLateText(days: number): string {
  return i18n._('{count, plural, one {{amount} day late} other {{amount} days late}}', counted(days))
}

export function daysLateOnText(days: number, date: string): string {
  return i18n._('{count, plural, one {{amount} day late. It was due on {date}.} other {{amount} days late. It was due on {date}.}}', counted(days, { date }))
}

export function expiredText(days: number): string {
  return i18n._('{count, plural, one {Expired {amount} day ago} other {Expired {amount} days ago}}', counted(days))
}

export function expiredOnText(days: number, date: string): string {
  return i18n._('{count, plural, one {Expired {amount} day ago, on {date}.} other {Expired {amount} days ago, on {date}.}}', counted(days, { date }))
}

function countedHours<V extends object>(hours: number, values?: V) {
  return { ...values as V, count: Math.round(hours), hours: formatHours(hours) }
}

export function hoursOverText(hours: number): string {
  return i18n._('{count, plural, one {{hours} over} other {{hours} over}}', countedHours(hours))
}

export function hoursOverAtText(hours: number, atReading: number, totalHours: boolean | undefined): string {
  const values = countedHours(hours, { reading: formatHours(atReading) })
  return totalHours
    ? i18n._('{count, plural, one {{hours} over. It was due at {reading} total.} other {{hours} over. It was due at {reading} total.}}', values)
    : i18n._('{count, plural, one {{hours} over. It was due at {reading}.} other {{hours} over. It was due at {reading}.}}', values)
}

export function dueTodayText(): string {
  return i18n._('Due today')
}

export function dueTodaySentence(): string {
  return i18n._('Due today.')
}

export function expiresTodayText(): string {
  return i18n._('Expires today')
}

export function expiresTodaySentence(): string {
  return i18n._('Expires today.')
}

export function dueNowText(): string {
  return i18n._('Due now')
}

export function dueNowSentence(atReading: number | null | undefined, totalHours: boolean | undefined): string {
  if (atReading == null) return i18n._('Due now.')
  const values = { reading: formatHours(atReading) }
  return totalHours ? i18n._('Due now, at {reading} total.', values) : i18n._('Due now, at {reading}.', values)
}

export function totalHoursText(hours: number): string {
  return i18n._('{hours} total', { hours: formatHours(hours) })
}

export function noDateText(): string {
  return i18n._('No date yet')
}

export function noDateSentence(): string {
  return i18n._("No date yet: log it once with the hour meter's reading.")
}

export function dueSoonLineText(timing: string): string {
  return i18n._('Due soon — {timing}', { timing })
}

export function mayBeOverdueLineText(timing: string): string {
  return i18n._('May be overdue — {timing}', { timing })
}

export function overdueStatusText(timing: string): string {
  return i18n._('Overdue, {timing}', { timing })
}

export function dueSoonStatusText(timing: string): string {
  return i18n._('Due soon, {timing}', { timing })
}

export function okStatusText(timing: string): string {
  return i18n._('OK, {timing}', { timing })
}

export function stillDaysLateText(days: number): string {
  return i18n._('{count, plural, one {Still {amount} day late} other {Still {amount} days late}}', counted(days))
}

export function stillExpiredText(days: number): string {
  return i18n._('{count, plural, one {Still expired {amount} day ago} other {Still expired {amount} days ago}}', counted(days))
}

export function stillHoursOverText(hours: number): string {
  return i18n._('{count, plural, one {Still {hours} over} other {Still {hours} over}}', countedHours(hours))
}

export function stillDueTodayText(): string {
  return i18n._('Still due today')
}

export function stillExpiresTodayText(): string {
  return i18n._('Still expires today')
}

export function stillDueNowText(): string {
  return i18n._('Still due now')
}

export function nextDateAndHoursText(date: string, hours: string): string {
  if (date !== '' && hours !== '') return i18n._('Next: {date} or {hours}', { date, hours })
  if (date !== '') return i18n._('Next: {date}', { date })
  return i18n._('Next: {hours}', { hours })
}

export function dateOrHoursText(date: string, hours: string): string {
  return i18n._('{date} or {hours}', { date, hours })
}
