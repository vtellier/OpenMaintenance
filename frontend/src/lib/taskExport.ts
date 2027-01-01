import { formatNumber } from '@/lib/locale'
import type { CalendarDate } from '@/lib/calendar-date'
import { shownIcon } from '@/lib/equipmentForm'
import { statusBadge } from '@/lib/equipmentGroups'
import { dueSoonStatusText, mayBeOverdueLineText, okStatusText, overdueStatusText } from '@/lib/dueText'
import { formatHours } from '@/lib/format'
import { lastInterventionOfTask } from '@/lib/interventions'
import { isReplacement } from '@/lib/meterReplacement'
import type { InterventionRow, TaskRow } from '@/lib/rows'
import { timingText } from '@/lib/timingText'
import { triggerText } from '@/lib/taskRow'

// Export tasks as a Markdown table (doc/gui/tasks.md, "Export tasks"). The
// Tasks tab's dialog calls these; the page only renders.

export interface TasksExport {
  equipment: { name?: string; icon?: string | null }
  /** The tasks to export, in the order of the table. */
  tasks: TaskRow[]
  /** The equipment's interventions, for each task's last one. */
  interventions: InterventionRow[]
  /** The day of the export, in the heading. */
  exportedOn: CalendarDate
}

/** The table's columns; one that is empty in every row is left out, unless it is always shown. */
const COLUMNS: { title: string; alwaysShown?: boolean }[] = [
  { title: 'Task', alwaysShown: true },
  { title: 'Description' },
  { title: 'Trigger' },
  { title: 'Status' },
  { title: 'Next due' },
  { title: 'Last done', alwaysShown: true },
  { title: 'Hours at last' },
  { title: 'Expiry date fitted' },
  { title: 'Location' },
  { title: 'Performed by' },
  { title: 'Comments' },
]

/** The heading, a blank line, then the table of the tasks (doc/gui/tasks.md, "The Markdown"). */
export function buildTasksMarkdown({ equipment, tasks, interventions, exportedOn }: TasksExport): string {
  // The export keeps YYYY-MM-DD: it is pasted elsewhere (doc/gui/design.md,
  // "Dates and numbers").
  const heading = `## ${shownIcon(equipment.icon)} ${equipment.name ?? ''} — maintenance tasks (${exportedOn})`
  const inTotal = interventions.some(isReplacement)
  // The timing texts read as of the day of the export, the day the reader
  // reads them, so the Markdown is the same whenever it is read back.
  const now = new Date(Number(exportedOn.slice(0, 4)), Number(exportedOn.slice(5, 7)) - 1, Number(exportedOn.slice(8, 10)))
  const rows = tasks.map(task => cells(task, lastInterventionOfTask(interventions, task.id), inTotal, now))
  const kept = COLUMNS.map((column, i) => column.alwaysShown === true || rows.some(r => r[i] !== ''))
  const keep = (values: string[]) => values.filter((_, i) => kept[i])
  const titles = keep(COLUMNS.map(c => c.title))
  return [
    heading,
    '',
    row(titles),
    '|' + titles.map(() => '---|').join(''),
    ...rows.map(r => row(keep(r))),
  ].join('\n')
}

/** `inTotal`: the equipment has an hour-meter replacement, so the next due hours are no counter's reading and say "total". */
function cells(task: TaskRow, last: InterventionRow | null, inTotal: boolean, now: Date): string[] {
  const nextDueHours = formatHours(task.nextDueHours)
  return [
    task.name ?? '',
    task.description ?? '',
    triggerText(task),
    exportStatusText(task, now),
    [task.nextDueDate ?? '', nextDueHours && inTotal ? nextDueHours + ' total' : nextDueHours].filter(Boolean).join(' • '),
    last ? last.date ?? '' : 'never',
    formatHours(last?.hoursAt),
    last?.expiryDate ?? '',
    last?.location ?? '',
    last?.performedBy ?? '',
    last?.comments ?? '',
  ]
}

function row(values: string[]): string {
  return '| ' + values.map(tableSafe).join(' | ') + ' |'
}

/**
 * The Status cell (doc/gui/tasks.md, "The Markdown"): the status word,
 * followed by the task's timing text when it adds something ("Overdue, 3 days
 * late", "Due soon, 15 Jan") — the same text every screen shows
 * (doc/gui/dashboard.md, "Timing text"), read as of the day of the export. An
 * incomplete task's timing text is its status word ("May be overdue"), so
 * nothing is added; a task with no due status has no cell.
 */
function exportStatusText(task: TaskRow, now: Date): string {
  if (task.dueStatus == null) return ''
  const badge = statusBadge(task.dueStatus)
  const timing = timingText(task, { now })
  if (timing == null || timing.short === badge.label) return badge.label
  return statusWithTimingText(task.dueStatus, timing.short)
}

function statusWithTimingText(status: NonNullable<TaskRow['dueStatus']>, timing: string): string {
  switch (status) {
    case 'overdue': return overdueStatusText(timing)
    case 'due_soon': return dueSoonStatusText(timing)
    case 'ok': return okStatusText(timing)
    case 'incomplete': return mayBeOverdueLineText(timing)
  }
}

/** Cell text a table row can hold: `\` and `|` escaped, line breaks as `<br>`. */
function tableSafe(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r\n|\r|\n/g, '<br>')
}

// ── The dialog ──

/** A shortcut of the dialog's bar. Each one replaces the selection. */
export type ExportShortcut = 'all' | 'overdue' | 'incomplete' | 'due_soon' | 'none'

/** The shortcut buttons, in order, with their labels. */
export const exportShortcuts: { shortcut: ExportShortcut; label: string }[] = [
  { shortcut: 'all', label: 'All' },
  { shortcut: 'overdue', label: 'Overdue' },
  { shortcut: 'incomplete', label: 'May be overdue' },
  { shortcut: 'due_soon', label: 'Due soon' },
  { shortcut: 'none', label: 'None' },
]

/** The ids of the tasks a shortcut selects, in the order of the tasks. */
export function selectionFor(shortcut: ExportShortcut, tasks: Pick<TaskRow, 'id' | 'dueStatus'>[]): number[] {
  const selected = tasks.filter(t => {
    if (shortcut === 'all') return true
    if (shortcut === 'none') return false
    return t.dueStatus === shortcut
  })
  return selected.flatMap(t => (t.id == null ? [] : [t.id]))
}

/**
 * The tasks to export: those of `sortedTasks` whose id is selected, in their
 * order. A selected id whose task is gone (the list reloaded under the
 * dialog) exports nothing.
 */
export function exportedTasks(sortedTasks: TaskRow[], selectedIds: number[]): TaskRow[] {
  return sortedTasks.filter(t => t.id != null && selectedIds.includes(t.id))
}

/** Whether a shortcut selects the tasks of one due status. */
export function isStatusShortcut(shortcut: ExportShortcut): boolean {
  return shortcut !== 'all' && shortcut !== 'none'
}

/** Overdue, Incomplete and Due soon are disabled on a decommissioned equipment: its tasks have no due status. */
export function shortcutDisabled(shortcut: ExportShortcut, decommissioned: boolean): boolean {
  return decommissioned && isStatusShortcut(shortcut)
}

/** The footer's count, "2 selected". */
export function exportSelectionText(count: number): string {
  return formatNumber(count) + ' selected'
}

// ── Copy ──

/** The file the Markdown downloads as when the clipboard is unavailable: "main-engine-tasks.md". */
export function exportFilename(equipmentName: string | undefined): string {
  const slug = (equipmentName ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  return (slug || 'equipment') + '-tasks.md'
}

/** What copyExport writes and downloads with; the browser's are in download.ts and `navigator.clipboard`. */
export interface ExportOutlets {
  /** `navigator.clipboard.writeText`; missing where the clipboard is (plain http on the LAN). */
  writeText: ((text: string) => Promise<void>) | undefined
  download: (filename: string, text: string) => void
}

/**
 * Copies the Markdown to the clipboard and resolves to the message to show.
 * When the clipboard is missing or refuses the write, the Markdown is
 * downloaded as `filename` instead, and the message says so.
 */
export async function copyExport(
  { markdown, count, filename }: { markdown: string; count: number; filename: string },
  { writeText, download }: ExportOutlets,
): Promise<string> {
  try {
    if (!writeText) throw new Error('No clipboard')
    await writeText(markdown)
    return `Copied ${formatNumber(count)} ${count === 1 ? 'task' : 'tasks'} to the clipboard`
  } catch {
    download(filename, markdown)
    return `Clipboard unavailable — downloaded ${filename}`
  }
}
