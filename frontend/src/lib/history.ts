import { Equipment } from '@generated/api/models/Equipment'
import { isCalendarDate } from '@/lib/calendar-date'
import { CalendarDate, dayMonthYearText } from '@/lib/calendar-date'
import { HistoryFilter, interventionsFor } from '@/lib/equipmentGroups'
import { newestFirst } from '@/lib/interventions'
import { spacePath } from '@/lib/spaceAddress'

// The History screen's list, rows and filters (doc/gui/history.md). Pages only
// render them.

type HistoryIntervention = {
  date?: CalendarDate | null
  taskId?: number | null
  equipmentId?: number | null
  exceptionalLabel?: string
}

/**
 * The equipment filter's select value: "<id>" for an equipment, "g:<id>" for
 * a group, "" for all equipments. parseFilterValue reads it back.
 */
export function filterValue(filter: HistoryFilter): string {
  if (filter == null) return ''
  return 'groupId' in filter ? 'g:' + filter.groupId : String(filter.equipmentId)
}

/** The filter a select value stands for (see filterValue); all equipments for "" or a value it cannot read. */
export function parseFilterValue(value: string): HistoryFilter {
  const isGroup = value.startsWith('g:')
  const id = parseInt(isGroup ? value.slice(2) : value, 10)
  if (Number.isNaN(id)) return null
  return isGroup ? { groupId: id } : { equipmentId: id }
}

/**
 * The interventions dated from `from` to `to`, both days included. '' leaves
 * that end open. With either end set, an intervention with no date is left
 * out. A range that ends before it starts keeps nothing.
 */
export function inDateRange<I extends HistoryIntervention>(interventions: I[], from: CalendarDate | '', to: CalendarDate | ''): I[] {
  // Calendar dates ('YYYY-MM-DD') compare in calendar order.
  let list = interventions
  if (from) list = list.filter(inv => inv.date != null && inv.date >= from)
  if (to) list = list.filter(inv => inv.date != null && inv.date <= to)
  return list
}

/** History's filters: the equipment filter and the date range ('' leaves an end open). */
export type HistoryFilters = {
  filter: HistoryFilter
  from: CalendarDate | ''
  to: CalendarDate | ''
}

/**
 * The History list: the interventions the equipment filter selects
 * (interventionsFor) and the date range keeps, newest first. Returns a new
 * array.
 */
export function historyList<I extends HistoryIntervention>(
  interventions: I[],
  { filter, from, to }: HistoryFilters,
  equipments: Pick<Equipment, 'id' | 'groupId'>[],
  tasks: { id?: number; equipmentId?: number }[],
): I[] {
  return newestFirst(inDateRange(interventionsFor(interventions, filter, equipments, tasks), from, to))
}

// ── The filters in the address (doc/gui/history.md, "Filters") ──

function positiveInt(value: string | null): number | null {
  if (value == null || !/^\d+$/.test(value)) return null
  const n = Number(value)
  return n > 0 ? n : null
}

function dateParam(value: string | null): CalendarDate | '' {
  return value != null && isCalendarDate(value) ? value : ''
}

/**
 * The filters an address carries: `?equipment=4`, `?group=2`,
 * `?from=…&to=…`. A value it cannot read is left unset; an equipment is read
 * before a group when the address names both. historyHref writes them back.
 */
export function historyFiltersOf(search: string): HistoryFilters {
  const params = new URLSearchParams(search)
  const equipmentId = positiveInt(params.get('equipment'))
  const groupId = positiveInt(params.get('group'))
  return {
    filter: equipmentId != null ? { equipmentId } : groupId != null ? { groupId } : null,
    from: dateParam(params.get('from')),
    to: dateParam(params.get('to')),
  }
}

/** The address of the History page with these filters; historyFiltersOf reads it back. */
export function historyHref(slug: string, { filter, from, to }: HistoryFilters): string {
  const params = new URLSearchParams()
  if (filter != null) {
    if ('groupId' in filter) params.set('group', String(filter.groupId))
    else params.set('equipment', String(filter.equipmentId))
  }
  if (from !== '') params.set('from', from)
  if (to !== '') params.set('to', to)
  const query = params.toString()
  return spacePath(slug, '/history') + (query === '' ? '' : '?' + query)
}

/**
 * What the Dates button says it holds on a phone: "Dates" with no date set,
 * "Since 1 Jan 2025" with a from date, "Until 31 Dec 2025" with a to date,
 * both days with the two.
 */
export function datesButtonText({ from, to }: HistoryFilters): string {
  if (from !== '' && to !== '') return dayMonthYearText(from) + ' – ' + dayMonthYearText(to)
  if (from !== '') return 'Since ' + dayMonthYearText(from)
  if (to !== '') return 'Until ' + dayMonthYearText(to)
  return 'Dates'
}

// ── The list: one section per year, the first 50 rows then Show more ──

/** How many rows the History page shows before Show more (doc/gui/history.md). */
export const HISTORY_PAGE_SIZE = 50

/** The rows shown: the first HISTORY_PAGE_SIZE, or all of them once Show more is asked. */
export function visibleHistoryRows<I>(list: I[], showAll: boolean): I[] {
  return showAll ? list : list.slice(0, HISTORY_PAGE_SIZE)
}

// ── The list's state carried over a full page load ──
// A row opens the past-work page on a full page load, which loses the list's
// state. The row stashes how many rows showed and the scroll position before
// leaving, and the page restores them when it loads at the same address —
// Back returns there (navigation.md, "Pages below a section": at the same
// scroll position). sessionStorage keeps the stash to the tab.

const VIEW_STASH_KEY = 'openmaintenance:history-view'

/** How the list showed when a row was opened: all the rows or the first 50, and the scroll position. */
export interface HistoryViewState {
  showAll: boolean
  scrollY: number
}

/** Stashes how the list showed at `url` (pathname + search), before a row's full page load. */
export function stashHistoryView(url: string, view: HistoryViewState): void {
  sessionStorage.setItem(VIEW_STASH_KEY, JSON.stringify({ url, ...view }))
}

/** The view stashed for this address, if any; a stash for another address reads as none. */
export function stashedHistoryView(url: string): HistoryViewState | null {
  const raw = sessionStorage.getItem(VIEW_STASH_KEY)
  if (raw === null) return null
  try {
    const parsed = JSON.parse(raw) as { url?: unknown, showAll?: unknown, scrollY?: unknown }
    if (parsed.url !== url) return null
    return { showAll: parsed.showAll === true, scrollY: typeof parsed.scrollY === 'number' ? parsed.scrollY : 0 }
  } catch {
    return null
  }
}

/** Clears the stashed view, once the page has restored it. */
export function clearStashedHistoryView(): void {
  sessionStorage.removeItem(VIEW_STASH_KEY)
}

/**
 * The rows of a newest-first list grouped into one section per year, newest
 * year first. The list is already sorted, so a year's rows are consecutive.
 * Undated rows form a last section with no year (''), which renders no
 * heading.
 */
export function historyYearSections<I extends { date?: CalendarDate | null }>(list: I[]): { year: string; rows: I[] }[] {
  const sections: { year: string; rows: I[] }[] = []
  for (const inv of list) {
    const year = inv.date != null && inv.date !== '' ? inv.date.slice(0, 4) : ''
    const last = sections[sections.length - 1]
    if (last != null && last.year === year) last.rows.push(inv)
    else sections.push({ year, rows: [inv] })
  }
  return sections
}

// ── A row's texts (doc/gui/history.md, "History page") ──

/** What was done: the task's name, or a one-off repair's own label. '' when unknown. */
export function historyItemTitle(inv: HistoryIntervention, tasks: { id?: number; name?: string }[]): string {
  if (inv.taskId == null) return inv.exceptionalLabel ?? ''
  return tasks.find(t => t.id === inv.taskId)?.name ?? ''
}

/**
 * A row's "Equipment / Task" column, joined by " / ": the old History row's
 * label, kept while the screen still renders the old rows (HistoryList);
 * historyItemTitle and historyItemSubtitle replace it on the new rows.
 */
export function historyItemLabel(
  inv: HistoryIntervention,
  equipments: Pick<Equipment, 'id' | 'name'>[],
  tasks: { id?: number; name?: string; equipmentId?: number }[],
): string {
  const parts: string[] = []
  if (inv.taskId == null) {
    const eq = equipments.find(e => e.id === inv.equipmentId)
    if (eq?.name) parts.push(eq.name)
    if (inv.exceptionalLabel) parts.push(inv.exceptionalLabel)
  } else {
    const task = tasks.find(t => t.id === inv.taskId)
    const eq = task?.equipmentId != null ? equipments.find(e => e.id === task.equipmentId) : undefined
    if (eq?.name) parts.push(eq.name)
    if (task?.name) parts.push(task.name)
  }
  return parts.join(' / ')
}

/** How many characters of a comment a row shows before the ellipsis. */
const COMMENT_START_LENGTH = 46

/**
 * The line under the title: the equipment's name (a standard intervention's
 * is its task's), then the start of its comment after " · " — the first 46
 * characters, with an ellipsis when the comment is longer. What is unknown or
 * unnamed is left out.
 */
export function historyItemSubtitle(
  inv: HistoryIntervention & { comments?: string | null },
  equipments: Pick<Equipment, 'id' | 'name'>[],
  tasks: { id?: number; name?: string; equipmentId?: number }[],
): string {
  let equipmentName: string | undefined
  if (inv.taskId == null) {
    equipmentName = equipments.find(e => e.id === inv.equipmentId)?.name
  } else {
    const task = tasks.find(t => t.id === inv.taskId)
    equipmentName = task?.equipmentId != null ? equipments.find(e => e.id === task.equipmentId)?.name : undefined
  }
  const parts: string[] = []
  if (equipmentName) parts.push(equipmentName)
  if (inv.comments) {
    parts.push(inv.comments.length > COMMENT_START_LENGTH
      ? inv.comments.slice(0, COMMENT_START_LENGTH) + '…'
      : inv.comments)
  }
  return parts.join(' · ')
}

// ── The empty states (doc/gui/history.md, "Empty") ──

/** Whether any of History's filters is set: an equipment or a group, or either end of the date range. */
export function hasFilter({ filter, from, to }: HistoryFilters): boolean {
  return filter != null || from !== '' || to !== ''
}

/**
 * What the History list says when it shows nothing, and the action it offers
 * (doc/gui/history.md, "Empty"): the filters match nothing, with Clear the
 * filters; or nothing is logged yet, with Log work — or Add your first
 * equipment when there is none.
 */
export function historyEmptyState({ interventionCount, equipmentCount, filters }: {
  interventionCount: number
  equipmentCount: number
  filters: HistoryFilters
}): { text: string; action: 'log-work' | 'add-equipment' | 'clear-filters' } {
  if (interventionCount > 0 || hasFilter(filters)) return { text: 'Nothing matches these filters.', action: 'clear-filters' }
  return {
    text: 'Nothing logged yet. Work you log appears here.',
    action: equipmentCount === 0 ? 'add-equipment' : 'log-work',
  }
}

/**
 * The old empty text, kept while the screen still renders the old empty
 * state; historyEmptyState replaces it (doc/gui/history.md, "Empty").
 */
export function historyEmptyText({ interventionCount, equipmentCount, filters }: {
  interventionCount: number
  equipmentCount: number
  filters: HistoryFilters
}): string {
  if (interventionCount > 0 || hasFilter(filters)) return 'No jobs match your filters.'
  return equipmentCount === 0
    ? "No jobs logged yet. Once you add equipment and log work, they'll appear here."
    : "No jobs logged yet. Once you log work, they'll appear here."
}
