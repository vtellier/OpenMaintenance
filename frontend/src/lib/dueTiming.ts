import { Task } from '@generated/api/models/Task'
import { daysLateText, dueNowText, dueTodayText, expiredText, expiresTodayText, hoursOverText } from '@/lib/dueText'
import { dueInHoursText, dueInText, expiresInText, spanOfDays } from '@/lib/durationText'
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
    if (days === 0) return dueTodayText()
    if (days < 0) return daysLateText(-days)
    return dueInText(spanOfDays(days))
  }
  if (task.dueTrigger === 'expiry') {
    const days = task.dueInDays
    if (days == null) return ''
    if (days === 0) return expiresTodayText()
    if (days < 0) return expiredText(-days)
    return expiresInText(spanOfDays(days))
  }
  if (task.dueTrigger === 'hours' && task.dueInHours != null) {
    const hours = Math.round(task.dueInHours)
    if (hours === 0) return dueNowText()
    return hours < 0 ? hoursOverText(-hours) : dueInHoursText(hours)
  }
  return ''
}
