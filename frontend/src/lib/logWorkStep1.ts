import { i18n } from '@lingui/core'
import { counted } from '@/lib/durationText'
import type { EquipmentRow, TaskRow } from '@/lib/rows'
import { isDecommissioned } from '@/lib/decommissioning'
import { spacePath } from '@/lib/spaceAddress'
import { byUrgency } from '@/lib/urgency'

// The rules of Log work's step 1, choose the jobs (doc/gui/interventions.md,
// "Step 1: choose the jobs" and "Where it opens from"): the tasks by section,
// the filter by task or equipment name, the one-off repair, the count on the
// Continue button, and the three ways in, read from the address and written
// to it. Pages only render them.

/** A section of the tasks to tick, in the spec's order. */
export type LogWorkSectionId = 'overdue' | 'cant-do-yet' | 'everything-else' | 'out-of-service'

export interface LogWorkSection {
  id: LogWorkSectionId
  heading: string
  tasks: TaskRow[]
}

const SECTION_IDS: LogWorkSectionId[] = ['overdue', 'cant-do-yet', 'everything-else', 'out-of-service']

function sectionHeading(id: LogWorkSectionId): string {
  switch (id) {
    case 'overdue':
      return i18n._('Overdue')
    case 'cant-do-yet':
      return i18n._("Can't do yet")
    case 'everything-else':
      return i18n._('Everything else')
    case 'out-of-service':
      return i18n._('Out of service')
  }
}

/**
 * Whether the filter keeps a task: it matches the task's name or its
 * equipment's, ignoring case, and an empty one matches everything. The filter
 * never unticks a task — ticking lives outside it — it only hides rows.
 */
export function taskMatchesFilter(task: Pick<TaskRow, 'name'>, equipmentName: string, filter: string): boolean {
  const needle = filter.trim().toLowerCase()
  if (needle === '') return true
  return (task.name ?? '').toLowerCase().includes(needle) || equipmentName.toLowerCase().includes(needle)
}

/**
 * The tasks to tick, by section (doc/gui/interventions.md, "Step 1: choose the
 * jobs"): Overdue, Can't do yet (the set-aside tasks, whatever their status),
 * Everything else, and last Out of service, the tasks of the decommissioned
 * equipment, which past work can still be logged on. Each section holds its
 * tasks in urgency order — the out-of-service ones, never due, in name order —
 * and the filter applies to every section. Sections with no task are left out.
 * An equipment id restrains the list to that equipment's tasks (an equipment
 * page opens Log work on its own): the text filter still applies on top.
 */
export function logWorkSections(tasks: TaskRow[], equipments: EquipmentRow[], filter: string, equipmentId: number | null = null): LogWorkSection[] {
  const equipmentOf = new Map(equipments.map(e => [e.id, e]))
  const groups: Record<LogWorkSectionId, TaskRow[]> = {
    'overdue': [],
    'cant-do-yet': [],
    'everything-else': [],
    'out-of-service': [],
  }
  for (const task of tasks) {
    if (equipmentId !== null && task.equipmentId !== equipmentId) continue
    const equipment = equipmentOf.get(task.equipmentId)
    if (!taskMatchesFilter(task, equipment?.name ?? '', filter)) continue
    if (equipment != null && isDecommissioned(equipment)) groups['out-of-service'].push(task)
    else if (task.setAside != null) groups['cant-do-yet'].push(task)
    else if (task.dueStatus === 'overdue') groups['overdue'].push(task)
    else groups['everything-else'].push(task)
  }
  return SECTION_IDS
    .map(id => ({ id, heading: sectionHeading(id), tasks: groups[id].sort(byUrgency) }))
    .filter(section => section.tasks.length > 0)
}

/**
 * The count on the Continue button: the ticked tasks, plus one when the
 * one-off repair has a text. A ticked id the space no longer has — an address
 * that names a gone task — counts for nothing.
 */
export function jobCount(ticked: ReadonlySet<number>, tasks: ReadonlyArray<Pick<TaskRow, 'id'>>, oneOffText: string): number {
  let count = 0
  for (const task of tasks) {
    if (task.id != null && ticked.has(task.id)) count += 1
  }
  if (oneOffText.trim() !== '') count += 1
  return count
}

/** The Continue button's text: what to do at 0, the count of jobs otherwise. */
export function continueLabel(count: number): string {
  return i18n._('{count, plural, =0 {Tick at least one task} one {Continue with {amount} job} other {Continue with {amount} jobs}}', counted(count))
}

export function logWorkLoadError(): string {
  return i18n._('Could not load the tasks. Try again.')
}

/** The way in, read from the address's query string (doc/gui/interventions.md, "Where it opens from"). */
export interface LogWorkEntry {
  /** The task of a task page or a Home card: ticked when the screen opens. */
  taskId: number | null
  /** The equipment of an equipment page: step 1 shows its tasks. */
  equipmentId: number | null
}

/** The way in of `/s/:slug/log?task=12` or `?equipment=4`; a value that is not a positive integer reads as none. */
export function logWorkEntry(search: string): LogWorkEntry {
  const params = new URLSearchParams(search)
  return { taskId: positiveInt(params.get('task')), equipmentId: positiveInt(params.get('equipment')) }
}

function positiveInt(value: string | null): number | null {
  if (value == null || !/^\d+$/.test(value)) return null
  const n = Number(value)
  return n > 0 ? n : null
}

/**
 * The address of the Log work page with the way in of an entry point
 * (doc/gui/interventions.md, "Where it opens from"): the navigation's plain
 * address, a task page's `?task=<id>` (the task ticked when the screen opens),
 * an equipment page's `?equipment=<id>` (step 1 showing its tasks only).
 * logWorkEntry reads the address back.
 */
export function logWorkHref(slug: string, wayIn: LogWorkEntry): string {
  const params = new URLSearchParams()
  if (wayIn.taskId != null) params.set('task', String(wayIn.taskId))
  if (wayIn.equipmentId != null) params.set('equipment', String(wayIn.equipmentId))
  const query = params.toString()
  return spacePath(slug, '/log') + (query === '' ? '' : '?' + query)
}
