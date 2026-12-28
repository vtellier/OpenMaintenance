import { detectLocale, formatCalendarDate } from '@/lib/locale'

/**
 * Timestamps: moments in time, such as when a file was uploaded, a backup was
 * made or the hour-meter was last read. They are shown in the user's timezone.
 * See "Calendar dates and timestamps" in doc/data-model.md.
 *
 * Calendar dates (intervention, commissioning, next due) are not timestamps:
 * see calendar-date.ts.
 *
 * Pages hold timestamps as ISO strings: their display rows (rows.ts) convert
 * the generated client's Date with fromApiTimestamp, so a row holds only
 * plain values that copy and compare as they are. Every helper here still
 * accepts a Date too.
 */
export type Timestamp = Date | string | null | undefined

/** A timestamp as display rows hold it: an ISO string such as '2026-05-14T08:30:00.000Z'. */
export type IsoTimestamp = string

const MS_PER_DAY = 1000 * 60 * 60 * 24
const STALE_HOURS_THRESHOLD_DAYS = 7

/**
 * The day of a timestamp in the user's timezone, in the short date format of
 * calendar-date.ts ("24 Apr", with its year when it is not this year's); ''
 * when unknown.
 */
export function formatTimestampDate(value: Timestamp, now: Date = new Date()): string {
  const d = parse(value)
  if (!d) return ''
  const day = String(d.getFullYear()).padStart(4, '0') + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  return formatCalendarDate(day, now, detectLocale())
}

/**
 * Time elapsed since a timestamp: "today" under a day, then in days up to 60
 * days and in months beyond ("1 day ago", "12 days ago", "5 months ago" —
 * doc/gui/design.md, "Dates and numbers": time passed is in days, then in
 * months, so no "m" that reads as months); 'never' when unknown. As
 * readingAgeText (hourMeters.ts) reads it.
 */
export function relativeTime(value: Timestamp): string {
  const d = parse(value)
  if (!d) return 'never'
  const days = Math.floor((Date.now() - d.getTime()) / MS_PER_DAY)
  if (days <= 0) return 'today'
  if (days === 1) return '1 day ago'
  if (days <= 60) return days + ' days ago'
  return Math.floor(days / 30) + ' months ago'
}

/** Whether the last hour-meter reading is older than the staleness threshold. */
export function isHoursStale(hoursUpdatedAt: Timestamp, now: Date = new Date()): boolean {
  return olderThanDays(hoursUpdatedAt, STALE_HOURS_THRESHOLD_DAYS, now)
}

/**
 * Reads a field the API types as `format: date-time` (created_at, updated_at,
 * hours_updated_at, uploaded_at): the generated client's Date, as the ISO
 * string pages keep. Missing or invalid: undefined.
 */
export function fromApiTimestamp(value: Date | null | undefined): IsoTimestamp | undefined {
  if (value == null || isNaN(value.getTime())) return undefined
  return value.toISOString()
}

function olderThanDays(value: Timestamp, days: number, now: Date = new Date()): boolean {
  const d = parse(value)
  if (!d) return true
  return (now.getTime() - d.getTime()) / MS_PER_DAY > days
}

function parse(value: Timestamp): Date | undefined {
  if (value == null) return undefined
  try {
    const d = new Date(value)
    return isNaN(d.getTime()) ? undefined : d
  } catch {
    return undefined
  }
}
