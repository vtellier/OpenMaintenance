import { i18n } from '@lingui/core'
import type { CalendarDate } from '@/lib/calendar-date'
import { counted } from '@/lib/durationText'
import { formatCalendarDate, formatHours, formatNumber } from '@/lib/locale'
import { isReplacement } from '@/lib/meterReplacement'
import type { InterventionRow } from '@/lib/rows'
import { parseSpaceAddress } from '@/lib/spaceAddress'
import { timingText } from '@/lib/timingText'
import type { TimingInput, TimingText } from '@/lib/timingText'

// The rules of the task page (doc/gui/tasks.md, "Task page"). Pages only
// render them. Where Back leads is the common rule of navigation.md,
// "Pages below a section", kept with the other navigation rules in
// navigation.ts; the name this page gives Back stays here.

/** What a failed load of the task page says, with Try again (doc/gui/design.md, "Layout"). */
export function taskLoadError(): string {
  return i18n._('Could not load the task. Try again.')
}

/** One part of a task's description: plain text, or a web address to render as a link. */
export interface DescriptionPart {
  text: string
  href: string | null
  /** Where the part starts in the description: its key when the page renders the parts. */
  start: number
}

/**
 * The name Back on the task page shows, naming where it leads
 * (navigation.md, "Pages below a section": Back with the name of where it
 * leads): the equipment's name when it leads to the equipment, and otherwise
 * the name of the in-app page it leads to — never the equipment's name for
 * another page. A page whose own name the task page does not load (another
 * equipment's or task's page) is named by its kind, and a path no page of
 * the app matches is named "Back".
 */
export function taskBackLabel(href: string, equipmentHref: string, equipmentName: string): string {
  const path = href.split(/[?#]/)[0]
  if (path === equipmentHref.split(/[?#]/)[0]) return equipmentName
  const rest = parseSpaceAddress(path)?.rest ?? path
  if (rest === '/' || rest === '') return i18n._('Home')
  if (rest === '/set-aside') return i18n._("Can't do yet")
  if (rest === '/equipments' || rest.startsWith('/equipments/')) return i18n._('equipment.list', {}, { message: 'Equipment' })
  if (rest === '/history' || rest.startsWith('/history/')) return i18n._('History')
  if (rest === '/search') return i18n._('Search')
  if (rest.startsWith('/tasks/')) return i18n._('Task')
  if (rest === '/space' || rest.startsWith('/space/')) return i18n._('Space settings')
  if (path === '/settings' || path.startsWith('/settings/')) return i18n._('Settings')
  return i18n._('Back')
}

/**
 * The question that confirms a task's delete (doc/gui/tasks.md, "Delete a
 * task"): what goes away — its logged jobs and all photos — and that it
 * cannot be undone. A task with nothing logged names only its photos.
 */
export function deleteTaskQuestion(jobCount: number): string {
  return i18n._(
    "{count, plural, =0 {Delete this task? All its photos go with it. This can't be undone.} one {Delete this task? Its {amount} logged job and all photos go with it. This can't be undone.} other {Delete this task? Its {amount} logged jobs and all photos go with it. This can't be undone.}}",
    counted(jobCount),
  )
}

/** The heading of the task's logged jobs (doc/gui/tasks.md, "Task page"). */
export function doneHeading(count: number): string {
  return i18n._('{count, plural, =0 {Never logged} one {Done once} other {Done {amount} times}}', counted(count))
}

/**
 * The line under the date of a "Done N times" row (doc/gui/tasks.md, "Task
 * page"): the comment, else the place, else "No comment". Only here: the
 * past-work page keeps "No comment.", as it shows the place among its facts,
 * and Done before and History do not change.
 */
export function doneRowSubtitle(inv: { comments?: string | null; location?: string | null }): string {
  return inv.comments || inv.location || i18n._('No comment')
}

export function doneRowTitle(inv: { date?: CalendarDate, hoursAt?: number | null }, now?: Date): string {
  const date = formatCalendarDate(inv.date, now)
  if (inv.hoursAt == null) return date
  return i18n._('{date} at {hours}', { date, hours: formatHours(inv.hoursAt) })
}

/** What a task page shows in place of the timing on an out-of-service equipment (doc/gui/tasks.md). */
export function outOfServiceText(equipmentName: string): string {
  return i18n._('{name} is out of service: this task is no longer due.', { name: equipmentName })
}

export function nextDateLabel(kind: string | undefined): string {
  return kind === 'expiry' ? i18n._('Expires on') : i18n._('Next by date')
}

/** What a delete adds to the address of the equipment page it moves to, so that page says "Task deleted." (a full page load loses state). */
export const taskDeletedHash = '#task-deleted'

/** Whether the equipment page was opened by a task's delete. */
export function wasTaskDeleted(hash: string): boolean {
  return hash === taskDeletedHash
}

const WEB_ADDRESS = /https?:\/\/[^\s]+/g

// The punctuation of the sentence around an address, which the address does
// not hold: the sentence marks always, a closing bracket only when it has no
// opening one in the address (a balanced one, as in a wiki address, stays).
const SENTENCE_MARKS = new Set(['.', ',', ';', ':', '!', '?', "'", '"'])
const CLOSING_BRACKETS: Record<string, string> = { ')': '(', ']': '[', '}': '{' }

/** The address without the trailing punctuation the sentence around it puts there. */
function addressHref(address: string): string {
  let href = address
  while (href.length > 0) {
    const last = href[href.length - 1]
    if (SENTENCE_MARKS.has(last)) {
      href = href.slice(0, -1)
      continue
    }
    const open = CLOSING_BRACKETS[last]
    if (open !== undefined && href.split(last).length > href.split(open).length) {
      href = href.slice(0, -1)
      continue
    }
    break
  }
  return href
}

/**
 * A task's description in parts: its web addresses as links, the rest as
 * plain text, the line breaks kept (doc/gui/tasks.md, "Task page": "with its
 * line breaks and its web addresses as links"). The punctuation of the
 * sentence around an address stays out of the link. The page renders the
 * parts in order, the links as <a>, in a block that keeps the line breaks.
 */
export function descriptionParts(description: string | null | undefined): DescriptionPart[] {
  if (!description) return []
  const parts: DescriptionPart[] = []
  let last = 0
  for (const match of description.matchAll(WEB_ADDRESS)) {
    const index = match.index
    const href = addressHref(match[0])
    if (index > last) parts.push({ text: description.slice(last, index), href: null, start: last })
    parts.push({ text: href, href, start: index })
    last = index + href.length
  }
  if (last < description.length) parts.push({ text: description.slice(last), href: null, start: last })
  return parts
}

/**
 * Whether the equipment's hours are read in total hours: it has an
 * hour-meter replacement (doc/data-model.md, "Total hours"). The facts and
 * the timing text then say "total".
 */
export function readsTotalHours(interventions: ReadonlyArray<Pick<InterventionRow, 'meterStart'>>): boolean {
  return interventions.some(isReplacement)
}

/**
 * The timing text of the task page, in its long form: none on an
 * out-of-service equipment, whose tasks are never due
 * (doc/gui/tasks.md, "Task page").
 */
export function taskPageTiming(task: TimingInput, totalHours: boolean, outOfService: boolean): TimingText | null {
  return outOfService ? null : timingText(task, { totalHours })
}
