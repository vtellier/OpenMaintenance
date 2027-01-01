import { i18n } from '@lingui/core'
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

function counted<V extends object>(count: number, values?: V): V & { count: number, amount: string } {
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
