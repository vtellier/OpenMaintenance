import { isReplacement } from '@/lib/meterReplacement'
import type { InterventionRow } from '@/lib/rows'
import { parseSpaceAddress } from '@/lib/spaceAddress'
import { timingText } from '@/lib/timingText'
import type { TimingInput, TimingText } from '@/lib/timingText'

// The rules of the task page (doc/gui/tasks.md, "Task page"; navigation.md,
// "Pages below a section"). Pages only render them.

/** What a failed load of the task page says, with Try again (doc/gui/design.md, "Layout"). */
export const TASK_LOAD_ERROR = 'Could not load the task. Try again.'

/** One part of a task's description: plain text, or a web address to render as a link. */
export interface DescriptionPart {
  text: string
  href: string | null
  /** Where the part starts in the description: its key when the page renders the parts. */
  start: number
}

/**
 * Where Back on the task page leads (navigation.md, "Pages below a section"):
 * the page the user came from when it was in the app, otherwise the page
 * above it, the task's equipment. A referrer of another site, the sign-in
 * page or an address off the app leads to the equipment too.
 */
export function taskBackHref(referrer: string, origin: string, equipmentHref: string): string {
  if (referrer === '') return equipmentHref
  let url: URL
  try {
    url = new URL(referrer)
  } catch {
    return equipmentHref
  }
  if (url.origin !== origin) return equipmentHref
  if (url.pathname === '/sign-in') return equipmentHref
  // `//host/path` as a link target leaves for another site.
  if (url.pathname.startsWith('//')) return equipmentHref
  return url.pathname + url.search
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
  if (rest === '/' || rest === '') return 'Home'
  if (rest === '/set-aside') return "Can't do yet"
  if (rest === '/equipments' || rest.startsWith('/equipments/')) return 'Equipment'
  if (rest === '/history' || rest.startsWith('/history/')) return 'History'
  if (rest.startsWith('/tasks/')) return 'Task'
  if (rest === '/space' || rest.startsWith('/space/')) return 'Space settings'
  if (path === '/settings' || path.startsWith('/settings/')) return 'Settings'
  return 'Back'
}

/**
 * The question that confirms a task's delete (doc/gui/tasks.md, "Delete a
 * task"): what goes away — its logged jobs and all photos — and that it
 * cannot be undone. A task with nothing logged names only its photos.
 */
export function deleteTaskQuestion(jobCount: number): string {
  const what = jobCount === 0
    ? 'All its photos go with it.'
    : jobCount === 1
      ? 'Its 1 logged job and all photos go with it.'
      : `Its ${jobCount} logged jobs and all photos go with it.`
  return `Delete this task? ${what} This can't be undone.`
}

/** The heading of the task's logged jobs (doc/gui/tasks.md, "Task page"). */
export function doneHeading(count: number): string {
  if (count === 0) return 'Never logged'
  return count === 1 ? 'Done once' : `Done ${count} times`
}

/** What a task page shows in place of the timing on an out-of-service equipment (doc/gui/tasks.md). */
export function outOfServiceText(equipmentName: string): string {
  return `${equipmentName} is out of service: this task is no longer due.`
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
 * Whether the task page opens Give the missing dates first, as its main
 * button (doc/gui/tasks.md, "Task page": on a task that may be overdue).
 * Never on an out-of-service equipment, whose tasks are never due.
 */
export function mayBeOverdue(task: Pick<TimingInput, 'dueStatus'>, outOfService: boolean): boolean {
  return !outOfService && task.dueStatus === 'incomplete'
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
