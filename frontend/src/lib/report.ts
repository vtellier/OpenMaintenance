import type { PrefsStorage } from '@/lib/browserStorage'
import { compareCalendarDates } from '@/lib/calendar-date'
import type { CalendarDate } from '@/lib/calendar-date'
import { isDecommissioned } from '@/lib/decommissioning'
import { responseOf } from '@/lib/format'
import { shownIcon } from '@/lib/equipmentForm'
import { interventionTaskLabel, lastInterventionOfTask } from '@/lib/interventions'
import { replacementsOf } from '@/lib/meterReplacement'
import type { EquipmentRow, InterventionRow, TaskRow } from '@/lib/rows'
import { REPORT_LANGS, reportText } from '@/lib/reportStrings'
import type { ReportKey, ReportLang } from '@/lib/reportStrings'
import { isDue } from '@/lib/dashboard'
import { isStatusShortcut, selectionFor, shortcutDisabled } from '@/lib/taskExport'
import type { ExportShortcut } from '@/lib/taskExport'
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

/** The title while the user has not typed one: the icon and the name. */
export function defaultReportTitle(equipment: Pick<EquipmentRow, 'icon' | 'name'>): string {
  return `${shownIcon(equipment.icon)} ${equipment.name ?? ''}`
}

/** What to keep as the title once the field holds `typed`: null (the default) when it is empty or the default itself, so a rename updates the report. */
export function storedTitle(typed: string, equipment: Pick<EquipmentRow, 'icon' | 'name'>): string | null {
  return typed.trim() === '' || typed === defaultReportTitle(equipment) ? null : typed
}

/** The report language for a browser language: its primary subtag when supported, else English. */
export function reportLangOf(navigatorLanguage: string | null | undefined): ReportLang {
  const subtag = (navigatorLanguage ?? '').split('-')[0].toLowerCase()
  return REPORT_LANGS.find(lang => lang === subtag) ?? 'en'
}

/**
 * The preferences before the user changes anything: the overdue,
 * incomplete and due soon tasks selected, in urgency order. On a decommissioned equipment, whose
 * tasks are never due, every task is selected, in name order.
 */
export function defaultReportPrefs(
  equipment: Pick<EquipmentRow, 'decommissionedAt'>,
  sortedTasks: TaskRow[],
  navigatorLanguage: string | null | undefined,
): ReportPrefs {
  const decommissioned = isDecommissioned(equipment)
  const tasks = [...sortedTasks].sort(decommissioned ? byName : byUrgency)
  const order = ids(tasks)
  const selected = decommissioned ? order : ids(tasks.filter(isDue))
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

/** What the report page says when its data could not be read: not found on a 404 (the equipment, or its tasks), else that the report failed to load. */
export function reportLoadError(err: unknown): string {
  return responseOf(err)?.status === 404 ? 'Equipment not found.' : 'Failed to load the report'
}

/** The Tasks group's count, "3 of 20 tasks selected". */
export function reportSelectionText(selected: number, total: number): string {
  return `${selected} of ${total} tasks selected`
}

/**
 * Whether a shortcut of the report's Tasks bar is disabled: the shared
 * decommissioned rule, and, on the report page, Overdue, Incomplete and Due
 * soon when they would select no task — clicking one would only swap the document for
 * noTaskSelected. All and None stay enabled whatever the list holds
 * (doc/gui/report.md, "The page on screen", Tasks); the Export dialog keeps
 * shortcutDisabled alone.
 */
export function reportShortcutDisabled(
  shortcut: ExportShortcut,
  tasks: Pick<TaskRow, 'id' | 'dueStatus'>[],
  decommissioned: boolean,
): boolean {
  if (shortcutDisabled(shortcut, decommissioned)) return true
  return isStatusShortcut(shortcut) && selectionFor(shortcut, tasks).length === 0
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
 * Every hour value of the document but the hour-meter's own goes through
 * here: the API's total hours, one scale across the hour-meters the equipment
 * had. They equal the reading on an equipment with no replacement.
 */
export function reportHours(reading: number | null | undefined, total: number | null | undefined): number | undefined {
  return total ?? reading ?? undefined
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

// ── Intervention days ──

/** A day on which the equipment has interventions, as the picker lists it. */
export interface InterventionDay {
  date: CalendarDate
  count: number
  /** The labels of the day's interventions, once each, shortened with "…". */
  labels: string
}

const MAX_DAY_LABELS = 60

/** The count of a day's interventions, "3 interventions". */
export function interventionCountText(count: number): string {
  return count === 1 ? '1 intervention' : `${count} interventions`
}

/** The days with an intervention, newest first. An intervention with no date is left out. `tasks` are the equipment's. */
export function interventionDays(interventions: InterventionRow[], tasks: TaskRow[]): InterventionDay[] {
  const dates = unique(interventions.flatMap(inv => (inv.date ? [inv.date] : [])))
  dates.sort((a, b) => compareCalendarDates(b, a))
  return dates.map(date => {
    const ofDay = interventions.filter(inv => inv.date === date)
    const labels = dayLabels(ofDay, tasks).join(', ')
    return {
      date,
      count: ofDay.length,
      labels: labels.length > MAX_DAY_LABELS ? labels.slice(0, MAX_DAY_LABELS - 1).trimEnd() + '…' : labels,
    }
  })
}

/** The distinct labels of interventions, in the order they were logged (by id). */
function dayLabels(interventions: InterventionRow[], tasks: TaskRow[]): string[] {
  return unique(byId(interventions).map(inv => interventionTaskLabel(inv, tasks).trim()).filter(label => label !== ''))
}

function byId<T extends { id?: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
}

// ── The document ──

export interface ReportColumn {
  key: 'number' | 'task' | 'overdue' | 'hours' | 'doneBy' | 'location'
  label: string
  /** The small line under the label. */
  sub?: string
}

/** A cell of the last intervention: its value, or "unknown" in italics. */
export interface ReportCell {
  text: string
  unknown: boolean
}

export interface ReportRow {
  id: number
  number: number
  task: string
  /** Line 1 of the Overdue cell, in bold when `bold`; `key` is the string it prints, so the note can tell a timing from the rest. */
  overdue: { text: string; bold: boolean; key: ReportKey | null }
  /** Line 2: the last intervention's date, or "never logged". */
  lastDate: string
  hours: ReportCell
  doneBy: ReportCell
  location: ReportCell
}

/** One day of Last interventions. */
export interface ReportHistoryLine {
  date: string
  /** The day's highest reading; '' when none has one. */
  hours: string
  /** In bold. */
  labels: string
  /** What follows the labels, with its leading " — "; '' when there is nothing. */
  details: string
  /** One line per comment, as "label: comment", line breaks kept; `id` is the intervention's. */
  comments: { id: number; text: string }[]
}

/** Everything the document prints, as strings and flags. */
export interface ReportDocument {
  lang: ReportLang
  title: string
  /** Null when empty. */
  subtitle: string | null
  /** The parts of the meta line, joined by " · ". */
  meta: string
  /** One line per hour-meter replacement, oldest first. */
  replacements: string[]
  /** Last interventions; null when no day with an intervention is ticked. */
  history: { heading: string; lines: ReportHistoryLine[] } | null
  /** The heading of Work to do. */
  heading: string
  columns: ReportColumn[]
  rows: ReportRow[]
  /** Replaces the table when no task is selected. */
  empty: string | null
  /** Under the table; null when there is no table. */
  note: string | null
  /** Whether Work to do starts on a new page: when the history prints. */
  workStartsNewPage: boolean
}

export interface ReportInput {
  equipment: EquipmentRow
  /** All of the equipment's tasks. */
  tasks: TaskRow[]
  /** The equipment's interventions. */
  interventions: InterventionRow[]
  prefs: ReportPrefs
  /** The day of the report. */
  today: CalendarDate
}

/** The document of the report: what prints, in the report's language (doc/gui/report.md, "The document"). */
export function buildReport({ equipment, tasks, interventions, prefs, today }: ReportInput): ReportDocument {
  const { lang } = prefs
  const text = (key: ReportKey, params?: Record<string, string>) => reportText(lang, key, params)
  const printed = printedTasks(tasks, prefs)
  const rows = printed.map((t, i) => rowOf(t, i + 1, equipment, interventions, lang))
  const hoursPrinted = equipment.tracksHours === true || rows.some(r => !r.hours.unknown)
  const history = historyOf(tasks, interventions, prefs)
  const replacements = replacementsOf(interventions, equipment.id)
  const inTotal = replacements.length > 0
  return {
    lang,
    title: prefs.title?.trim() || defaultReportTitle(equipment),
    subtitle: prefs.subtitle.trim() || null,
    meta: metaOf(equipment, inTotal, today, lang),
    replacements: replacements.map(r => text('meterReplaced', {
      date: r.date ? formatReportDate(r.date, lang) : '',
      old: formatReportHours(r.hoursAt ?? 0, lang),
      new: formatReportHours(r.meterStart ?? 0, lang),
    })),
    history,
    heading: text('workToDo'),
    columns: columnsOf(lang, hoursPrinted, inTotal),
    rows,
    empty: rows.length === 0 ? text('noTaskSelected') : null,
    note: noteOf(lang, hoursPrinted, inTotal, rows),
    workStartsNewPage: history !== null,
  }
}

/** The selected tasks, in the order of the list. */
function printedTasks(tasks: TaskRow[], prefs: ReportPrefs): TaskRow[] {
  return prefs.order.flatMap(id => (prefs.selected.includes(id) ? tasks.filter(t => t.id === id) : []))
}

function metaOf(equipment: EquipmentRow, inTotal: boolean, today: CalendarDate, lang: ReportLang): string {
  const text = (key: ReportKey, params: Record<string, string>) => reportText(lang, key, params)
  const parts: string[] = []
  if (equipment.tracksHours && equipment.hours != null) {
    const hours = formatReportHours(equipment.hours, lang)
    const total = reportHours(equipment.hours, equipment.hoursTotal)
    parts.push(inTotal && total !== undefined
      ? text('hourMeterTotal', { hours, total: formatReportHours(total, lang) })
      : text('hourMeter', { hours }))
  }
  if (isDecommissioned(equipment) && equipment.decommissionedAt) parts.push(text('decommissionedOn', { date: formatReportDate(equipment.decommissionedAt, lang) }))
  parts.push(text('asOf', { date: formatReportDate(today, lang) }))
  return parts.join(' · ')
}

function columnsOf(lang: ReportLang, hoursPrinted: boolean, inTotal: boolean): ReportColumn[] {
  const text = (key: ReportKey) => reportText(lang, key)
  const columns: ReportColumn[] = [
    { key: 'number', label: text('colNumber') },
    { key: 'task', label: text('colTask') },
    { key: 'overdue', label: text('colOverdue'), sub: text('colOverdueSub') },
    { key: 'hours', label: text(inTotal ? 'colTotalHours' : 'colHours'), sub: text('colHoursSub') },
    { key: 'doneBy', label: text('colDoneBy') },
    { key: 'location', label: text('colLocation'), sub: text('colLocationSub') },
  ]
  return hoursPrinted ? columns : columns.filter(c => c.key !== 'hours')
}

/**
 * The notes under the table, each only when the document shows what it
 * explains — a note about nothing the reader can see is noise — and none at
 * all when none applies (doc/gui/report.md, "Note").
 */
function noteOf(lang: ReportLang, hoursPrinted: boolean, inTotal: boolean, rows: ReportRow[]): string | null {
  if (rows.length === 0) return null
  const notes: string[] = []
  if (rows.some(r => r.overdue.key !== null && OVERDUE_TIMING.includes(r.overdue.key))) notes.push(reportText(lang, 'noteOverdue'))
  if (hoursPrinted) notes.push(reportText(lang, inTotal ? 'noteTotalHours' : 'noteHours'))
  if (rows.some(r => r.overdue.key === 'dateUnknown' || (hoursPrinted && r.hours.unknown) || r.doneBy.unknown || r.location.unknown)) notes.push(reportText(lang, 'noteUnknown'))
  if (rows.some(r => r.overdue.key === 'readingUnknown')) notes.push(reportText(lang, 'noteReading'))
  notes.push(reportText(lang, 'noteLocation'))
  return notes.join(' ')
}

function rowOf(task: TaskRow, number: number, equipment: EquipmentRow, interventions: InterventionRow[], lang: ReportLang): ReportRow {
  const last = lastInterventionOfTask(interventions, task.id)
  const known = (value: string | undefined): ReportCell => {
    const trimmed = value?.trim() ?? ''
    return trimmed === '' ? { text: reportText(lang, 'unknown'), unknown: true } : { text: trimmed, unknown: false }
  }
  const hours = reportHours(last?.hoursAt, last?.hoursTotal)
  return {
    id: task.id ?? 0,
    number,
    task: task.name ?? '',
    overdue: overdueCell(task, last !== null, equipment, lang),
    lastDate: last?.date ? formatReportDate(last.date, lang) : reportText(lang, 'neverLogged'),
    hours: hours === undefined ? known(undefined) : { text: formatReportHours(hours, lang), unknown: false },
    doneBy: known(last?.performedBy),
    location: known(last?.location),
  }
}

/**
 * The timing values the Overdue cell's line 1 shows: the branches of
 * overdueCell below emit exactly these, and the Overdue note explains exactly
 * these (doc/gui/report.md, "Overdue cell" and "Note"). A new timing value
 * goes in this list and in a branch below it.
 */
const OVERDUE_TIMING: ReportKey[] = ['daysLate', 'hoursLate', 'dueToday', 'dueNow', 'dueInDays', 'dueInHours']

/**
 * Line 1 of the Overdue cell (doc/gui/report.md, "Overdue cell"). The trigger
 * and the amounts are the API's: nothing is derived from dates.
 */
function overdueCell(task: TaskRow, hasIntervention: boolean, equipment: EquipmentRow, lang: ReportLang): { text: string; bold: boolean; key: ReportKey | null } {
  const say = (key: ReportKey, bold: boolean, n?: number) =>
    ({ text: reportText(lang, key, n === undefined ? {} : { n: formatReportNumber(n, lang) }), bold, key })
  const none = { text: '—', bold: false, key: null }
  if (isDecommissioned(equipment)) return none
  if (task.kind !== 'expiry' && !hasIntervention) return say('dateUnknown', true)
  if (task.kind === 'expiry' && task.dueInDays == null) return say('noExpiryDate', true)
  if (task.dueStatus === 'incomplete' && task.missing?.includes('hours_reading')) return say('readingUnknown', true)
  if (task.dueTrigger === 'months' || task.dueTrigger === 'expiry') {
    const days = task.dueInDays
    if (days == null) return none
    if (days < 0) return say('daysLate', true, -days)
    return days === 0 ? say('dueToday', false) : say('dueInDays', false, days)
  }
  if (task.dueTrigger === 'hours' && task.dueInHours != null) {
    const hours = Math.round(task.dueInHours)
    if (hours < 0) return say('hoursLate', true, -hours)
    return hours === 0 ? say('dueNow', false) : say('dueInHours', false, hours)
  }
  return none
}

function historyOf(tasks: TaskRow[], interventions: InterventionRow[], prefs: ReportPrefs): ReportDocument['history'] {
  const { lang } = prefs
  const dates = unique(prefs.days.filter(day => interventions.some(inv => inv.date === day)))
  dates.sort(compareCalendarDates)
  if (dates.length === 0) return null
  const lines = dates.map(date => {
    const ofDay = byId(interventions.filter(inv => inv.date === date))
    const readings = ofDay.flatMap(inv => {
      const hours = reportHours(inv.hoursAt, inv.hoursTotal)
      return hours === undefined ? [] : [hours]
    })
    const distinct = (values: (string | undefined)[]) => unique(values.map(v => v?.trim() ?? '').filter(v => v !== ''))
    const around = [...distinct(ofDay.map(inv => inv.location)), ...distinct(ofDay.map(inv => inv.performedBy))]
    return {
      date: formatReportDate(date, lang),
      hours: readings.length === 0 ? '' : formatReportHours(Math.max(...readings), lang),
      labels: dayLabels(ofDay, tasks).join(', '),
      details: around.length === 0 ? '' : ' — ' + around.join(' · '),
      comments: prefs.comments ? commentLines(ofDay, tasks, lang) : [],
    }
  })
  return { heading: reportText(lang, 'lastInterventions'), lines }
}

function commentLines(interventions: InterventionRow[], tasks: TaskRow[], lang: ReportLang): { id: number; text: string }[] {
  const colon = (lang === 'fr' ? '\u00A0' : '') + ': '
  return interventions.flatMap(inv => {
    const comment = inv.comments?.trim() ?? ''
    return comment === '' ? [] : [{ id: inv.id ?? 0, text: interventionTaskLabel(inv, tasks).trim() + colon + comment }]
  })
}
