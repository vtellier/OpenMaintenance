import { i18n } from '@lingui/core'
import { Task } from '@generated/api/models/Task'
import { dueLine, isDue } from '@/lib/dashboard'
import { counted } from '@/lib/durationText'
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
  if (task.kind === 'expiry') return i18n._('Replace before its expiry date')
  const hours = task.hoursInterval ? formatHours(task.hoursInterval) : null
  const months = task.monthsInterval ? task.monthsInterval : null
  if (hours != null && months != null) {
    return i18n._('Every {hours} or {count, plural, one {{amount} month} other {{amount} months}}', counted(months, { hours }))
  }
  if (hours != null) return i18n._('Every {hours}', { hours })
  if (months != null) return i18n._('{count, plural, one {Every {amount} month} other {Every {amount} months}}', counted(months))
  return ''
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
