import { Task } from '@generated/api/models/Task'
import { CalendarDate, formatCalendarDate } from '@/lib/calendar-date'
import { dueLine, isDue } from '@/lib/dashboard'
import { statusBadge } from '@/lib/equipmentGroups'
import { formatHours } from '@/lib/format'

// What a task row on an equipment's Tasks tab says (doc/gui/tasks.md,
// "Content"): its trigger summary, its urgency indicator and its last
// intervention. Pages only render it.

/**
 * The trigger summary (doc/gui/tasks.md, "Interval text"): "Every 100 h or
 * 6 months", "Every 250 h", "Every 24 months", with one "Every" whatever the
 * intervals. An expiry task reads "Replace before its expiry date". Empty for
 * an interval task with no interval.
 */
export function triggerText(task: Pick<Task, 'kind' | 'hoursInterval' | 'monthsInterval'>): string {
  if (task.kind === 'expiry') return 'Replace before its expiry date'
  const parts: string[] = []
  if (task.hoursInterval) parts.push(formatHours(task.hoursInterval))
  if (task.monthsInterval) parts.push(task.monthsInterval + (task.monthsInterval === 1 ? ' month' : ' months'))
  return parts.length ? 'Every ' + parts.join(' or ') : ''
}

/**
 * The urgency indicator under the task's name: its class and its text, as on
 * the Dashboard (dueLine: "32 h over", "Due soon — Expires in 12 days",
 * "May be overdue — no expiry date"). An OK task reads
 * "OK" alone. None when the task has no due status: its equipment is
 * decommissioned, and its tasks are never due.
 */
export function dueIndicator(task: Pick<Task, 'dueStatus' | 'missing' | 'dueTrigger' | 'dueInDays' | 'dueInHours'>): { className: string; text: string } | null {
  if (isDue(task)) return dueLine(task)
  if (task.dueStatus === 'ok') {
    const badge = statusBadge('ok')
    return { className: badge.className, text: badge.label }
  }
  return null
}

/**
 * What follows "Last: " on the row, from the task's last intervention
 * (lastInterventionOfTask in interventions.ts): its date, and its reading
 * when it has one ("2026-03-27 • 380 h"), or "never".
 */
export function lastDoneText(last: { date?: CalendarDate | null; hoursAt?: number | null } | null): string {
  if (!last) return 'never'
  return formatCalendarDate(last.date) + (last.hoursAt != null ? ' • ' + formatHours(last.hoursAt) : '')
}

/**
 * The photo count on the row's "Last:" line: "📷 1 photo", "📷 2 photos".
 * None when the task has no photo. It is text, not a control (doc/gui/tasks.md,
 * "Content").
 */
export function photoCountText(photoCount: number | undefined): string | null {
  if (!photoCount) return null
  return `📷 ${photoCount} ${photoCount === 1 ? 'photo' : 'photos'}`
}
