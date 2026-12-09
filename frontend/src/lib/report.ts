import type { PrefsStorage } from '@/lib/browserStorage'
import { compareCalendarDates } from '@/lib/calendar-date'
import type { CalendarDate } from '@/lib/calendar-date'
import { lastInterventionOfTask } from '@/lib/interventions'
import type { EquipmentRow, InterventionRow, TaskRow } from '@/lib/rows'
import { REPORT_LANGS } from '@/lib/reportStrings'
import type { ReportLang } from '@/lib/reportStrings'
import { byUrgency } from '@/lib/urgency'

// The equipment report's rules (doc/gui/report.md): what is printed, in which
// order and language, and what is remembered per browser. The page only
// renders what these functions return.

// ── Preferences ──

/** What the user chooses on the report page, and what is remembered per equipment. */
export interface ReportPrefs {
  lang: ReportLang
  /** The document's title; null while the default (icon and name) is used. */
  title: string | null
  subtitle: string
  /** The ids of every task, in the order of the list. */
  order: number[]
  /** The ids of the tasks that print, in any order: they print in `order`. */
  selected: number[]
  /** The intervention days that print in Last interventions. */
  days: CalendarDate[]
  /** Whether the intervention comments print. */
  comments: boolean
}

/** The report language for a browser language: its primary subtag when supported, else English. */
export function reportLangOf(navigatorLanguage: string | null | undefined): ReportLang {
  const subtag = (navigatorLanguage ?? '').split('-')[0].toLowerCase()
  return REPORT_LANGS.find(lang => lang === subtag) ?? 'en'
}

/**
 * The preferences before the user changes anything: the overdue and due soon
 * tasks selected, in urgency order. On a decommissioned equipment, whose
 * tasks are never due, every task is selected, in name order.
 */
export function defaultReportPrefs(
  equipment: Pick<EquipmentRow, 'decommissionedAt'>,
  sortedTasks: TaskRow[],
  navigatorLanguage: string | null | undefined,
): ReportPrefs {
  const decommissioned = equipment.decommissionedAt != null
  const tasks = [...sortedTasks].sort(decommissioned ? byName : byUrgency)
  const order = ids(tasks)
  const selected = decommissioned ? order : ids(tasks.filter(t => t.dueStatus === 'overdue' || t.dueStatus === 'due_soon'))
  return {
    lang: reportLangOf(navigatorLanguage),
    title: null,
    subtitle: '',
    order,
    selected,
    days: [],
    comments: false,
  }
}

function byName(a: Pick<TaskRow, 'id' | 'name'>, b: Pick<TaskRow, 'id' | 'name'>): number {
  return (a.name ?? '').localeCompare(b.name ?? '') || (a.id ?? 0) - (b.id ?? 0)
}

function ids(tasks: Pick<TaskRow, 'id'>[]): number[] {
  return tasks.flatMap(t => (t.id == null ? [] : [t.id]))
}

/**
 * The saved preferences (the parsed JSON of the storage) checked against the
 * loaded data: the tasks and the days that are gone are dropped, and a task
 * that is new is appended unselected, in urgency order. A value of another
 * version or the wrong shape gives the defaults.
 *
 * `sortedTasks` are the equipment's tasks in urgency order; `days` the days
 * that have an intervention.
 */
export function reconcileReportPrefs(
  saved: unknown,
  defaults: ReportPrefs,
  sortedTasks: TaskRow[],
  days: CalendarDate[],
): ReportPrefs {
  if (!isSavedPrefs(saved)) return defaults
  const known = new Set(ids(sortedTasks))
  const order = unique(saved.order.filter(id => known.has(id)))
  const inOrder = new Set(order)
  const appended = ids(sortedTasks).filter(id => !inOrder.has(id))
  return {
    lang: saved.lang,
    title: saved.title,
    subtitle: saved.subtitle,
    order: [...order, ...appended],
    selected: unique(saved.selected.filter(id => known.has(id))),
    days: unique(saved.days.filter(day => days.includes(day))),
    comments: saved.comments,
  }
}

type SavedPrefs = ReportPrefs & { v: 1 }

const DAY = /^\d{4}-\d{2}-\d{2}$/

function isSavedPrefs(value: unknown): value is SavedPrefs {
  if (typeof value !== 'object' || value === null) return false
  const p = value as Record<string, unknown>
  return p.v === 1
    && REPORT_LANGS.includes(p.lang as ReportLang)
    && (p.title === null || typeof p.title === 'string')
    && typeof p.subtitle === 'string'
    && isListOf(p.order, n => typeof n === 'number')
    && isListOf(p.selected, n => typeof n === 'number')
    && isListOf(p.days, d => typeof d === 'string' && DAY.test(d))
    && typeof p.comments === 'boolean'
}

function isListOf(value: unknown, test: (item: unknown) => boolean): boolean {
  return Array.isArray(value) && value.every(test)
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)]
}

// ── Storage ──

function storageKey(equipmentId: number): string {
  return 'openmaintenance:report:' + equipmentId
}

/**
 * The preferences kept for this equipment, reconciled with the loaded data
 * (reconcileReportPrefs). The defaults when nothing is kept, when it is not
 * JSON, or when the storage refuses.
 */
export function readReportPrefs(
  storage: PrefsStorage,
  equipmentId: number,
  defaults: ReportPrefs,
  sortedTasks: TaskRow[],
  days: CalendarDate[],
): ReportPrefs {
  try {
    const text = storage.getItem(storageKey(equipmentId))
    if (text == null) return defaults
    return reconcileReportPrefs(JSON.parse(text), defaults, sortedTasks, days)
  } catch {
    return defaults
  }
}

/** Keeps the preferences for this equipment; the page works without storage. */
export function writeReportPrefs(storage: PrefsStorage, equipmentId: number, prefs: ReportPrefs): void {
  try {
    storage.setItem(storageKey(equipmentId), JSON.stringify({ v: 1, ...prefs }))
  } catch { /* storage unavailable: the choices last for this page only */ }
}

/** Forgets the preferences of this equipment (Reset). */
export function clearReportPrefs(storage: PrefsStorage, equipmentId: number): void {
  try {
    storage.removeItem(storageKey(equipmentId))
  } catch { /* storage unavailable: nothing was kept */ }
}

// ── Order ──

/** The order of the list once the task moves by `delta` places; unchanged at the ends or for an unknown id. A new array. */
export function moveTask(order: number[], id: number, delta: number): number[] {
  const from = order.indexOf(id)
  const to = from + delta
  if (from < 0 || to < 0 || to >= order.length) return [...order]
  const moved = [...order]
  moved.splice(from, 1)
  moved.splice(to, 0, id)
  return moved
}

/** The order once the task is inserted before `beforeId`, or at the end when it is null (a drop). Unchanged for an unknown id. */
export function moveTaskBefore(order: number[], id: number, beforeId: number | null): number[] {
  if (!order.includes(id) || (beforeId !== null && !order.includes(beforeId))) return [...order]
  const moved = order.filter(other => other !== id)
  const at = beforeId === null ? moved.length : moved.indexOf(beforeId)
  moved.splice(at, 0, id)
  return moved
}

/** A sort of the task list. */
export type ReportSort = 'urgency' | 'oldest' | 'name'

/**
 * The ids of the tasks in the order of a sort: by urgency; by oldest last
 * intervention (the tasks never logged first, ties by urgency); by name, then
 * id. `interventions` are the equipment's.
 */
export function sortedOrder(sort: ReportSort, tasks: TaskRow[], interventions: InterventionRow[]): number[] {
  const sorted = [...tasks]
  if (sort === 'urgency') sorted.sort(byUrgency)
  if (sort === 'name') sorted.sort(byName)
  if (sort === 'oldest') {
    const last = (t: TaskRow) => lastInterventionOfTask(interventions, t.id)?.date
    sorted.sort((a, b) => compareCalendarDates(last(a), last(b)) || byUrgency(a, b))
  }
  return ids(sorted)
}

// ── Formats ──

/**
 * Every hour value of the document goes through here, so that total hours
 * across an hour-meter replacement (#118) change in one place. For now, the
 * reading as stored.
 */
export function reportHours(hoursAt: number | null | undefined, _equipment: Pick<EquipmentRow, 'tracksHours'>): number | undefined {
  return hoursAt ?? undefined
}

/**
 * A calendar date in the report language: "26 mai 2025", "May 26, 2025". The
 * UTC time zone keeps the day from shifting; it is not the app's date format,
 * since the reader may live in another country.
 */
export function formatReportDate(date: CalendarDate, lang: ReportLang): string {
  const [year, month, day] = date.split('-').map(Number)
  return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)))
}

/** A whole number in the report language: "8 247", "8,247". */
export function formatReportNumber(n: number, lang: ReportLang): string {
  return new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(n)
}

/** An hour value: the number, a no-break space and "h", which never break across lines. */
export function formatReportHours(hours: number, lang: ReportLang): string {
  return formatReportNumber(hours, lang) + ' h'
}
