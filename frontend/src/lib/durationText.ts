import { i18n } from '@lingui/core'
import { formatHours } from '@/lib/format'
import { LANGUAGE_REGION, SUPPORTED_REGIONS, formatNumber } from '@/lib/locale'
import type { Language, Locale, Region } from '@/lib/locale'

export type Span = { unit: 'days' | 'months', count: number }

export type Age = Span | { unit: 'today' | 'never' }

export function spanOfDays(days: number): Span {
  return days <= 60 ? { unit: 'days', count: days } : { unit: 'months', count: Math.floor(days / 30) }
}

export function ageOfDays(days: number): Age {
  return days <= 0 ? { unit: 'today' } : spanOfDays(days)
}

function activeLocale(): Locale {
  const [language, region] = i18n.locale.split('-') as [Language, Region | undefined]
  return { language, region: region && SUPPORTED_REGIONS.includes(region) ? region : LANGUAGE_REGION[language] }
}

export function counted<V extends object>(count: number, values?: V): V & { count: number, amount: string } {
  return { ...values as V, count, amount: formatNumber(count, activeLocale()) }
}

export function ageText(age: Age): string {
  switch (age.unit) {
    case 'never': return i18n._('never')
    case 'today': return i18n._('today')
    case 'days': return i18n._('{count, plural, one {{amount} day ago} other {{amount} days ago}}', counted(age.count))
    case 'months': return i18n._('{count, plural, one {{amount} month ago} other {{amount} months ago}}', counted(age.count))
  }
}

export function readText(age: Age): string {
  switch (age.unit) {
    case 'never': return i18n._('read never')
    case 'today': return i18n._('read today')
    case 'days': return i18n._('{count, plural, one {read {amount} day ago} other {read {amount} days ago}}', counted(age.count))
    case 'months': return i18n._('{count, plural, one {read {amount} month ago} other {read {amount} months ago}}', counted(age.count))
  }
}

export function readSuffixText(age: Age): string {
  switch (age.unit) {
    case 'never': return i18n._(', read never')
    case 'today': return i18n._(', read today')
    case 'days': return i18n._('{count, plural, one {, read {amount} day ago} other {, read {amount} days ago}}', counted(age.count))
    case 'months': return i18n._('{count, plural, one {, read {amount} month ago} other {, read {amount} months ago}}', counted(age.count))
  }
}

export function namedReadText(name: string, age: Age): string {
  switch (age.unit) {
    case 'never': return i18n._('{name}, read never', { name })
    case 'today': return i18n._('{name}, read today', { name })
    case 'days': return i18n._('{count, plural, one {{name}, read {amount} day ago} other {{name}, read {amount} days ago}}', counted(age.count, { name }))
    case 'months': return i18n._('{count, plural, one {{name}, read {amount} month ago} other {{name}, read {amount} months ago}}', counted(age.count, { name }))
  }
}

export function sameNumberText(reading: string, age: Age): string {
  switch (age.unit) {
    case 'never': return i18n._('{reading}, read never. If it has not run since, save the same number.', { reading })
    case 'today': return i18n._('{reading}, read today. If it has not run since, save the same number.', { reading })
    case 'days': return i18n._('{count, plural, one {{reading}, read {amount} day ago. If it has not run since, save the same number.} other {{reading}, read {amount} days ago. If it has not run since, save the same number.}}', counted(age.count, { reading }))
    case 'months': return i18n._('{count, plural, one {{reading}, read {amount} month ago. If it has not run since, save the same number.} other {{reading}, read {amount} months ago. If it has not run since, save the same number.}}', counted(age.count, { reading }))
  }
}

export function lastSeenAgeText(age: Age | { unit: 'yesterday' }): string {
  switch (age.unit) {
    case 'never': return i18n._('Never')
    case 'today': return i18n._('Last seen today')
    case 'yesterday': return i18n._('Last seen yesterday')
    case 'days': return i18n._('{count, plural, one {Last seen {amount} day ago} other {Last seen {amount} days ago}}', counted(age.count))
    case 'months': return i18n._('{count, plural, one {Last seen {amount} month ago} other {Last seen {amount} months ago}}', counted(age.count))
  }
}

export function dueInText(span: Span): string {
  return span.unit === 'days'
    ? i18n._('{count, plural, one {in {amount} day} other {in {amount} days}}', counted(span.count))
    : i18n._('{count, plural, one {in {amount} month} other {in {amount} months}}', counted(span.count))
}

export function expiresInText(span: Span): string {
  return span.unit === 'days'
    ? i18n._('{count, plural, one {Expires in {amount} day} other {Expires in {amount} days}}', counted(span.count))
    : i18n._('{count, plural, one {Expires in {amount} month} other {Expires in {amount} months}}', counted(span.count))
}

export function nextOnText(date: string, span: Span | null): string {
  if (span === null) return i18n._('Next on {date}.', { date })
  return span.unit === 'days'
    ? i18n._('{count, plural, one {Next on {date}, in {amount} day.} other {Next on {date}, in {amount} days.}}', counted(span.count, { date }))
    : i18n._('{count, plural, one {Next on {date}, in {amount} month.} other {Next on {date}, in {amount} months.}}', counted(span.count, { date }))
}

export function expiresOnText(date: string, span: Span | null): string {
  if (span === null) return i18n._('Expires on {date}.', { date })
  return span.unit === 'days'
    ? i18n._('{count, plural, one {Expires on {date}, in {amount} day.} other {Expires on {date}, in {amount} days.}}', counted(span.count, { date }))
    : i18n._('{count, plural, one {Expires on {date}, in {amount} month.} other {Expires on {date}, in {amount} months.}}', counted(span.count, { date }))
}

export function nextOnDateText(date: string): string {
  return i18n._('Next on {date}', { date })
}

export function expiresOnDateText(date: string): string {
  return i18n._('Expires {date}', { date })
}

export function dueInHoursText(hours: number): string {
  return i18n._('in {hours}', { hours: formatHours(hours) })
}

export function hoursLeftText(hours: number): string {
  return i18n._('{count, plural, one {{hours} left} other {{hours} left}}', { count: Math.round(hours), hours: formatHours(hours) })
}

export function atMostHoursLeftText(hours: number): string {
  return i18n._('{count, plural, one {at most {hours} left} other {at most {hours} left}}', { count: Math.round(hours), hours: formatHours(hours) })
}

export function nextHoursText(hours: number, atReading: number | null | undefined, totalHours: boolean | undefined): string {
  const count = Math.round(hours)
  const values = { count, hours: formatHours(hours) }
  if (atReading == null) return i18n._('{count, plural, one {Next {hours} left.} other {Next {hours} left.}}', values)
  const atValues = { count, hours: formatHours(hours), reading: formatHours(atReading) }
  return totalHours
    ? i18n._('{count, plural, one {Next at {reading} total, {hours} left.} other {Next at {reading} total, {hours} left.}}', atValues)
    : i18n._('{count, plural, one {Next at {reading}, {hours} left.} other {Next at {reading}, {hours} left.}}', atValues)
}

export function inviteExpiryText(left: { unit: 'hours' | 'days', count: number } | null): string {
  if (left === null) return i18n._('expired')
  return left.unit === 'hours'
    ? i18n._('{count, plural, one {expires in {amount} hour} other {expires in {amount} hours}}', counted(left.count))
    : i18n._('{count, plural, one {expires in {amount} day} other {expires in {amount} days}}', counted(left.count))
}

export function tryAgainText(minutes: number | null): string {
  return minutes === null
    ? i18n._('Too many attempts. Try again later.')
    : i18n._('{count, plural, one {Too many attempts. Try again in {amount} minute.} other {Too many attempts. Try again in {amount} minutes.}}', counted(minutes))
}
