import { i18n } from '@lingui/core'
import type { Equipment } from '@generated/api/models/Equipment'
import type { FileInfo } from '@generated/api/models/FileInfo'
import type { Task } from '@generated/api/models/Task'
import { compareNames, formatCalendarDate } from '@/lib/locale'
import type { CalendarDate } from '@/lib/calendar-date'
import { counted } from '@/lib/durationText'
import { DecommissionableEquipment, isDecommissioned } from '@/lib/decommissioning'
import { responseOf, formatHours } from '@/lib/format'
import { hasNoReading, noReadingText } from '@/lib/incomplete'
import { newestFirst } from '@/lib/interventions'
import { photoThumbnailUrl } from '@/lib/photos'
import type { PhotoCopySize } from '@/lib/photos'
import { triggerText } from '@/lib/taskRow'
import { readText } from '@/lib/durationText'
import { ageSince, formatTimestampDate, isHoursStale, Timestamp } from '@/lib/timestamp'
import { byUrgency } from '@/lib/urgency'

// The equipment page (doc/gui/equipments.md, "Equipment page"): everything
// about one equipment on one page, with no tabs — its nine parts, the
// hour-meter block, the task rows of the maintenance program, Done before,
// the photo grid and About. The old tab addresses open the page at a part.
// Pages only render these rules.

/**
 * An old tab address of the equipment page (the tabs of before v3.0.0):
 * '' for the page itself, then /history, /documents and /info.
 */
export type DetailTab = '' | 'history' | 'documents' | 'info'

/**
 * The part an old tab address opens the page at (doc/gui/equipments.md,
 * "Equipment page": the old addresses open the page at Done before,
 * Documents and About), as the id of its section; null for the page itself.
 */
export function partIdOfTab(tab: DetailTab): string | null {
  switch (tab) {
    case 'history': return 'done-before'
    case 'documents': return 'documents'
    case 'info': return 'about'
    default: return null
  }
}

// ── The hour-meter block (part 3) ──

type HourMeterEquipment = Pick<Equipment, 'tracksHours' | 'hours' | 'hoursTotal'> & { hoursUpdatedAt?: Timestamp }

/**
 * What the hour-meter block reads as the reading (doc/gui/equipments.md,
 * "Equipment page"): "512 h", "No reading yet" without one, and once the
 * equipment has an hour-meter replacement the total follows:
 * "1,491 h, 2,925 h in total".
 */
export function hourMeterReadingText(eq: HourMeterEquipment, hasReplacement: boolean): string {
  if (hasNoReading(eq)) return noReadingText()
  const reading = formatHours(eq.hours)
  return hasReplacement ? i18n._('{reading}, {total} in total', { reading, total: formatHours(eq.hoursTotal) }) : reading
}

/** When the reading was taken: "read 12 days ago". */
export function hourMeterReadText(eq: { hoursUpdatedAt?: Timestamp }): string {
  return readText(ageSince(eq.hoursUpdatedAt))
}

/**
 * The class of the block's "read …" text: the warning color once the reading
 * is more than 7 days old, on an equipment in service (doc/gui/equipments.md,
 * "Equipment page"; doc/gui/design.md, "Colors": warning is for an old hour
 * meter). Plain otherwise, and never on a decommissioned equipment.
 */
export function hourMeterReadClassName(eq: DecommissionableEquipment & { hoursUpdatedAt?: Timestamp }): string {
  return !isDecommissioned(eq) && isHoursStale(eq.hoursUpdatedAt) ? 'text-warning' : ''
}

// ── The task rows of the maintenance program (part 4) ──

/**
 * The line under a task row's name (doc/gui/tasks.md, "Task row"): its
 * interval text, with "· set aside" added on a set-aside task.
 */
export function taskRowSubtitle(task: Pick<Task, 'kind' | 'hoursInterval' | 'monthsInterval'> & { setAside?: unknown }): string {
  const interval = triggerText(task)
  return task.setAside != null ? i18n._('{interval} · set aside', { interval }) : interval
}

type RankedTask = Parameters<typeof byUrgency>[0]

/**
 * The order of the maintenance program's rows (doc/gui/tasks.md, "Task
 * row"): urgency order, the set-aside tasks included, in their place; on a
 * decommissioned equipment, name order, then id.
 */
export function taskRowsInOrder<T extends RankedTask>(tasks: T[], outOfService: boolean): T[] {
  if (!outOfService) return [...tasks].sort(byUrgency)
  return [...tasks].sort((a, b) => {
    const name = compareNames(a.name, b.name)
    return name !== 0 ? name : (a.id ?? 0) - (b.id ?? 0)
  })
}

/** The picture of an equipment: what to render where it is shown. */
export type EquipmentThumbnail = { kind: 'equipment-photo'; url: string } | { kind: 'emoji' }

/**
 * The picture of an equipment (doc/gui/photos.md, "Where they show"): its
 * main photo, or its emoji without one. A photo missing on the server falls back
 * to the emoji, as no photo would. The url is the copy at the size the
 * screen shows the picture at: small on rows, medium on cards and the top
 * of the equipment page.
 */
export function equipmentThumbnail(
  eq: { photo?: Pick<FileInfo, 'url' | 'missing'> | null } | undefined,
  size: PhotoCopySize,
): EquipmentThumbnail {
  if (eq?.photo != null && !eq.photo.missing) return { kind: 'equipment-photo', url: photoThumbnailUrl(eq.photo.url, size) }
  return { kind: 'emoji' }
}

/** The picture of a task row: what to render in its thumbnail. */
export type TaskRowThumbnail = { kind: 'task-photo' | 'equipment-photo', url: string } | { kind: 'emoji' }

/**
 * The picture of a task row (doc/gui/photos.md, "Where they show"): the
 * task's first photo, or its equipment's picture — the photo, or the emoji
 * without one. A photo missing on the server falls back to the emoji, as no
 * photo would. The urls are the copies at the size the screen shows the
 * picture at.
 */
export function taskRowThumbnail(
  task: Pick<Task, 'photoUrl'>,
  eq: { photo?: Pick<FileInfo, 'url' | 'missing'> | null },
  size: PhotoCopySize,
): TaskRowThumbnail {
  if (task.photoUrl != null && task.photoUrl !== '') return { kind: 'task-photo', url: photoThumbnailUrl(task.photoUrl, size) }
  return equipmentThumbnail(eq, size)
}

// ── Done before (part 8) ──

/** How many interventions Done before lists: the 6 latest. */
export const DONE_BEFORE_LIMIT = 6

/** The interventions Done before lists (doc/gui/equipments.md, "Equipment page"): the 6 latest, newest first. */
export function doneBeforeRows<I extends { date?: CalendarDate | null }>(interventions: I[]): I[] {
  return newestFirst(interventions).slice(0, DONE_BEFORE_LIMIT)
}

// ── The photo grid (part 6) ──

/** How many photos the grid shows before "All N photos". */
export const PHOTO_GRID_LIMIT = 6

/**
 * The photos the grid shows (doc/gui/photos.md, "Photo grid"): the first 6,
 * or all of them once "All N photos" has been asked for.
 */
export function photoGridVisible<P>(photos: P[], showAll: boolean): P[] {
  return showAll ? photos : photos.slice(0, PHOTO_GRID_LIMIT)
}

/** Whether the grid offers "All N photos": only beyond the 6 it shows. */
export function showsAllPhotosButton(count: number): boolean {
  return count > PHOTO_GRID_LIMIT
}

/** The button that shows the rest in place: "All 42 photos". */
export function allPhotosText(count: number): string {
  return i18n._('{count, plural, one {All {amount} photo} other {All {amount} photos}}', counted(count))
}

// ── About (part 9) ──

/** One row of About: its label, its value, and the way to fill it in when a value is missing. */
export interface AboutRow {
  label: string
  value: string
  /** The way to give a value the app cannot know; absent when there is nothing to fill in. */
  action?: { label: string, href: string }
}

type AboutEquipment = {
  commissionedAt?: CalendarDate | null
  decommissionedAt?: CalendarDate | null
  groupId?: number | null
  createdAt?: Timestamp
}

/**
 * The rows of About (doc/gui/equipments.md, "Equipment page"): in service
 * since, out of service since, the group, and the day the equipment was
 * added. A date that is not given is left out, except in service since
 * while a task lacks its starting point: "Not given", with the way to give
 * it. The group is left out when the equipment has none.
 */
export function aboutRows(
  eq: AboutEquipment,
  groupName: string | null,
  lacksStartingPoint: boolean,
  giveDateHref: string,
): AboutRow[] {
  const rows: AboutRow[] = []
  if (eq.commissionedAt != null && eq.commissionedAt !== '') {
    rows.push({ label: i18n._('In service since'), value: formatCalendarDate(eq.commissionedAt) })
  } else if (lacksStartingPoint) {
    rows.push({ label: i18n._('In service since'), value: i18n._('Not given'), action: { label: i18n._('Give the date'), href: giveDateHref } })
  }
  if (isDecommissioned(eq)) {
    rows.push({ label: i18n._('Out of service since'), value: formatCalendarDate(eq.decommissionedAt) })
  }
  if (eq.groupId != null && groupName != null) {
    rows.push({ label: i18n._('Group'), value: groupName })
  }
  rows.push({ label: i18n._('Added'), value: formatTimestampDate(eq.createdAt) })
  return rows
}

// ── The page itself ──

/** An action of the equipment page's ⋯ menu. */
export type EquipmentPageMenuAction = 'edit' | 'report' | 'export' | 'correct' | 'replacement' | 'delete'

/** One entry of the ⋯ menu: the action the page takes, and its label. */
export interface EquipmentPageMenuEntry {
  action: EquipmentPageMenuAction
  label: string
}

function menuLabel(action: EquipmentPageMenuAction): string {
  switch (action) {
    case 'edit': return i18n._('Edit')
    case 'report': return i18n._('Report')
    case 'export': return i18n._('Export tasks')
    case 'correct': return i18n._('Correct the reading')
    case 'replacement': return i18n._('Hour meter replaced')
    case 'delete': return i18n._('Delete equipment')
  }
}

/**
 * The entries of the equipment page's ⋯ menu, in their order
 * (doc/gui/equipments.md, "Equipment page"): Edit; Report and Export tasks,
 * only while the equipment has tasks (doc/gui/tasks.md, "Export tasks":
 * neither is shown when it has none); Correct the reading, only when it
 * tracks hours and has a reading, and Hour meter replaced, only when it
 * tracks hours; Delete equipment last.
 */
export function equipmentPageMenu(eq: Pick<Equipment, 'tracksHours' | 'hours'>, hasTasks: boolean): EquipmentPageMenuEntry[] {
  const actions: EquipmentPageMenuAction[] = ['edit']
  if (hasTasks) actions.push('report', 'export')
  if (eq.tracksHours === true) {
    if (!hasNoReading(eq)) actions.push('correct')
    actions.push('replacement')
  }
  actions.push('delete')
  return actions.map(action => ({ action, label: menuLabel(action) }))
}

/**
 * What an equipment page says when the equipment could not be read: it does
 * not exist or is not in one of the account's spaces (the server answers 404
 * for both), or the load failed.
 */
export function equipmentLoadError(err: unknown): string {
  return responseOf(err)?.status === 404 ? i18n._('Equipment not found.') : i18n._('Failed to load equipment')
}
