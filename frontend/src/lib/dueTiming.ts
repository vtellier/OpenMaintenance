import { Task } from '@generated/api/models/Task'
import { formatHours } from '@/lib/format'
import { missingText } from '@/lib/incomplete'

// Timing text of a task's due status: "3d ago", "today", "in 12d",
// "120 h ago", "now", "in 8 h". An expiry task reads "Expires in 12 days",
// "Expires today" or "Expired 3 days ago". An incomplete task has no amount:
// its text names everything it lacks (incomplete.ts). Rendered from the trigger and amount the API
// computes (due_trigger, due_in_days, due_in_hours), never guessed from the
// next due date. Spec: doc/gui/dashboard.md, "Timing text".
export function dueTimingText(task: Pick<Task, 'dueStatus' | 'missing' | 'dueTrigger' | 'dueInDays' | 'dueInHours'>): string {
  if (task.dueStatus === 'incomplete') return missingText(task)
  if (task.dueTrigger === 'months') {
    const days = task.dueInDays
    if (days == null) return ''
    if (days === 0) return 'today'
    return days < 0 ? -days + 'd ago' : 'in ' + days + 'd'
  }
  if (task.dueTrigger === 'expiry') {
    const days = task.dueInDays
    if (days == null) return ''
    if (days === 0) return 'Expires today'
    return days < 0 ? 'Expired ' + countDays(-days) + ' ago' : 'Expires in ' + countDays(days)
  }
  if (task.dueTrigger === 'hours' && task.dueInHours != null) {
    const hours = Math.round(task.dueInHours)
    if (hours === 0) return 'now'
    return hours < 0 ? formatHours(-hours) + ' ago' : 'in ' + formatHours(hours)
  }
  return ''
}

function countDays(days: number): string {
  return days === 1 ? '1 day' : days + ' days'
}
