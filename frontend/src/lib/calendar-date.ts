/**
 * Calendar dates: the intervention date, the commissioning date and a task's
 * next due date. See "Calendar dates and timestamps" in doc/data-model.md.
 *
 * A calendar date is a day on the calendar with no time of day and no
 * timezone, held as a 'YYYY-MM-DD' string. That string is also the value of an
 * <input type="date">, and 'YYYY-MM-DD' strings compare and sort in calendar
 * order, so pages keep calendar dates in this form, in their state and in
 * their forms. They convert only when talking to the API, through the
 * functions at the bottom of this file: what they load goes through the
 * display rows of rows.ts, and what they send through the form modules
 * (interventionForm.ts, taskForm.ts, equipmentForm.ts), which call toApiDate
 * and optionalApiDate.
 *
 * Every date field of the API is `format: date`, with no exception: the
 * intervention date, the commissioning and decommissioning dates, the expiry
 * dates and a task's next due date. Timestamps (created_at, upload time,
 * hour-meter freshness) are moments in time, not calendar dates: see
 * timestamp.ts.
 */

/** A day on the calendar, 'YYYY-MM-DD'. */
export type CalendarDate = string

const PATTERN = /^\d{4}-\d{2}-\d{2}$/
const MS_PER_DAY = 24 * 60 * 60 * 1000

/** Today in the user's timezone: the default date of a new intervention. */
export function today(): CalendarDate {
  return localDay(new Date())
}

export const MONTH_ABBREVIATIONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * Text shown for a calendar date: "24 Apr", with its year when it is not this
 * year's ("24 Apr 2027"). A date in the next 120 days leaves its year out even
 * across New Year; the days are counted in whole days from the local today, so
 * the text cannot be misread whatever the reader's country (doc/gui/design.md,
 * "Dates and numbers"). The names are fixed English: the localisation settings
 * are not built. '' when there is none.
 *
 * This function is deprecated for slice 2A of issue #389. Use the locale-aware
 * formatCalendarDate from '@/lib/locale' instead.
 */
export function formatCalendarDate(date: CalendarDate | null | undefined, now: Date = new Date()): string {
  if (date == null || !isCalendarDate(date)) return ''
  const year = Number(date.slice(0, 4))
  const month = Number(date.slice(5, 7))
  const day = Number(date.slice(8, 10))
  const text = day + ' ' + MONTH_ABBREVIATIONS[month - 1]
  if (year === now.getFullYear()) return text
  const gap = Math.round((Date.UTC(year, month - 1, day) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / MS_PER_DAY)
  return gap > 0 && gap <= 120 ? text : text + ' ' + year
}



/**
 * A calendar date as "1 Jan 2025": the day, the month and the year, the year
 * always shown (the Dates button of History says what it holds, whatever the
 * current year is). '' for a date that is not a calendar date.
 */
export function dayMonthYearText(date: CalendarDate): string {
  if (!isCalendarDate(date)) return ''
  return Number(date.slice(8, 10)) + ' ' + MONTH_ABBREVIATIONS[Number(date.slice(5, 7)) - 1] + ' ' + date.slice(0, 4)
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/**
 * A calendar date as Home's header reads it: "Thursday 24 December"
 * (doc/gui/dashboard.md, "Header"). The names are fixed English: the
 * localisation settings are not built (doc/gui/design.md, "Dates and
 * numbers"). Read at the date's UTC midnight, so the text is the same in
 * every timezone: a calendar date has none.
 */
export function longDateText(date: CalendarDate): string {
  const d = utcMidnight(date)
  return `${WEEKDAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]}`
}

/**
 * Orders calendar dates for sort(): earlier dates first, and a missing date
 * before any date. Sort newest first with `(a, b) => compareCalendarDates(b, a)`.
 */
export function compareCalendarDates(a: CalendarDate | null | undefined, b: CalendarDate | null | undefined): number {
  const x = a ?? ''
  const y = b ?? ''
  return x < y ? -1 : x > y ? 1 : 0
}

// ── Date arithmetic ──

/** Whole days from the epoch to a calendar date, counted at UTC midnight: no timezone shifts them. */
export function dayNumber(date: CalendarDate): number {
  return Date.parse(date + 'T00:00:00Z') / MS_PER_DAY
}

/** A calendar date plus days: the day that many days later or earlier. */
export function addDays(date: CalendarDate, days: number): CalendarDate {
  return utcDay(new Date((dayNumber(date) + days) * MS_PER_DAY))
}

/** The first day of a calendar date's month. */
export function firstOfMonth(date: CalendarDate): CalendarDate {
  return format(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 1)
}

/**
 * A calendar date plus months, on the same day of the month, or the target
 * month's last day when that day does not exist there: Jan 31 + 1 month is
 * Feb 28, not Mar 3 — the backend's addMonths (doc/data-model.md, #80).
 */
export function addMonths(date: CalendarDate, months: number): CalendarDate {
  const first = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + months, 1))
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  return format(first.getUTCFullYear(), first.getUTCMonth() + 1, Math.min(Number(date.slice(8, 10)), lastDay))
}

// ── API boundary ──

/**
 * Reads a field the API types as `format: date` (the intervention date,
 * commissioned_at, next_due_date). The generated client parses its
 * 'YYYY-MM-DD' as UTC midnight.
 */
export function fromApiDate(value: Date | null | undefined): CalendarDate | undefined {
  if (value == null || isNaN(value.getTime())) return undefined
  return utcDay(value)
}

/**
 * Request value for a `format: date` field. The generated client sends
 * `toISOString().substring(0, 10)`, so the Date must be UTC midnight of the
 * day: the day picked is the day sent, whatever the timezone. The backend
 * accepts today's date in every timezone (it refuses only a date after today
 * in UTC+14).
 */
export function toApiDate(date: CalendarDate): Date {
  return utcMidnight(date)
}

/** An optional date field's request value: none while it is empty or missing. */
export function optionalApiDate(date: CalendarDate | null | undefined): Date | undefined {
  return date ? toApiDate(date) : undefined
}

/**
 * The `today` of every request that answers tasks: the server computes their
 * due status for the user's date, not the UTC date ("Today" in
 * doc/data-model.md, #279).
 */
export function apiToday(): Date {
  return toApiDate(today())
}

// ── Internals ──

/** Whether a string is a calendar date, 'YYYY-MM-DD' and a real day. */
export function isCalendarDate(value: string): boolean {
  if (!PATTERN.test(value)) return false
  const d = new Date(value + 'T00:00:00Z')
  return !isNaN(d.getTime()) && utcDay(d) === value
}

function utcMidnight(date: CalendarDate): Date {
  if (!isCalendarDate(date)) throw invalid(date)
  return new Date(date + 'T00:00:00Z')
}

function localDay(d: Date): CalendarDate {
  return format(d.getFullYear(), d.getMonth() + 1, d.getDate())
}

function utcDay(d: Date): CalendarDate {
  return format(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

function format(year: number, month: number, day: number): CalendarDate {
  return String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0')
}

function invalid(date: string): RangeError {
  return new RangeError('Not a calendar date (YYYY-MM-DD): ' + JSON.stringify(date))
}
