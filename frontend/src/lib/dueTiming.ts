import { Task } from '@generated/api/models/Task'
import { formatHours } from '@/lib/format'
import { missingText } from '@/lib/incomplete'

// Timing text of a task's due status (doc/gui/design.md, "Words on screen"
// and "Dates and numbers"): how late a task is stays in days ("15 days late",
// "32 h over"); the time left reads in days up to 60 days, then in months
// ("in 12 days", "in 5 months"). An expiry task reads "Expires in 12 days",
// "Expires today" or "Expired 3 days ago". An incomplete task has no amount:
// its text names everything it lacks (incomplete.ts). Rendered from the trigger and amount the API
// computes (due_trigger, due_in_days, due_in_hours), never guessed from the
// next due date.
export function dueTimingText(task: Pick<Task, 'dueStatus' | 'missing' | 'dueTrigger' | 'dueInDays' | 'dueInHours'>): string {
  if (task.dueStatus === 'incomplete') return missingText(task)
  if (task.dueTrigger === 'months') {
    const days = task.dueInDays
    if (days == null) return ''
    if (days === 0) return 'Due today'
    if (days < 0) return countDays(-days) + ' late'
    return days <= 60 ? 'in ' + countDays(days) : 'in ' + countMonths(days)
  }
  if (task.dueTrigger === 'expiry') {
    const days = task.dueInDays
    if (days == null) return ''
    if (days === 0) return 'Expires today'
    if (days < 0) return 'Expired ' + countDays(-days) + ' ago'
    return days <= 60 ? 'Expires in ' + countDays(days) : 'Expires in ' + countMonths(days)
  }
  if (task.dueTrigger === 'hours' && task.dueInHours != null) {
    const hours = Math.round(task.dueInHours)
    if (hours === 0) return 'Due now'
    return hours < 0 ? formatHours(-hours) + ' over' : 'in ' + formatHours(hours)
  }
  return ''
}

function countDays(days: number): string {
  return days === 1 ? '1 day' : days + ' days'
}

// The time left beyond 60 days reads in months (design.md, "Dates and numbers").
function countMonths(days: number): string {
  return Math.floor(days / 30) + ' months'
}
