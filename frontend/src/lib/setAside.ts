import { i18n } from '@lingui/core'
import type { SetAsideInput, SetAsideInputReasonEnum } from '@generated/api/models/SetAsideInput'
import type { Task } from '@generated/api/models/Task'
import { apiToday, optionalApiDate, toApiDate } from '@/lib/calendar-date'
import type { CalendarDate } from '@/lib/calendar-date'
import { counted } from '@/lib/durationText'
import { formatCalendarDate } from '@/lib/locale'
import { extractErrorMessage } from '@/lib/format'
import type { SetAsideRow, TaskRow } from '@/lib/rows'
import { byUrgency } from '@/lib/urgency'

// The rules of Set aside and the Can't do yet page (doc/gui/tasks.md, "Set
// aside" and "Can't do yet page"; doc/data-model.md, "Set aside"). Pages only
// render them.

/** A reason a task can need first. */
export type SetAsideReason = SetAsideInputReasonEnum

/** The reasons, in the order the form and the Can't do yet page show them. */
export const SET_ASIDE_REASONS: readonly SetAsideReason[] = ['professional', 'part', 'moment', 'other']

/** The reason as a choice of the form, and as who or what when a row has none. */
export function reasonLabel(reason: SetAsideReason): string {
  switch (reason) {
    case 'professional': return i18n._('A professional')
    case 'part': return i18n._('A part')
    case 'moment': return i18n._('The right moment')
    case 'other': return i18n._('Something else')
  }
}

/** The reason as what the task needs: "needs a professional". */
export function reasonNeed(reason: SetAsideReason): string {
  switch (reason) {
    case 'professional': return i18n._('a professional')
    case 'part': return i18n._('a part')
    case 'moment': return i18n._('the right moment')
    case 'other': return i18n._('something else')
  }
}

/** The title of the set-aside note on the task page (doc/gui/tasks.md, "Task page"). */
export function setAsideNoteTitle(reason: SetAsideReason): string {
  switch (reason) {
    case 'professional': return i18n._("Can't do yet: needs a professional")
    case 'part': return i18n._("Can't do yet: needs a part")
    case 'moment': return i18n._("Can't do yet: needs the right moment")
    case 'other': return i18n._("Can't do yet: needs something else")
  }
}

/**
 * The line under the note's title: who or what, and the return date
 * ("Rigger, back on 22 Feb"), each only when there is one.
 */
export function setAsideNoteDetail(aside: SetAsideRow, now: Date = new Date()): string {
  const date = aside.until != null ? formatCalendarDate(aside.until, now) : ''
  if (aside.note && date !== '') return i18n._('{note}, back on {date}', { note: aside.note, date })
  if (aside.note) return aside.note
  if (date !== '') return i18n._('back on {date}', { date })
  return ''
}

/** The heading of a Can't do yet section: "Needs a professional". */
export function setAsideSectionHeading(reason: SetAsideReason): string {
  switch (reason) {
    case 'professional': return i18n._('Needs a professional')
    case 'part': return i18n._('Needs a part')
    case 'moment': return i18n._('Needs the right moment')
    case 'other': return i18n._('Needs something else')
  }
}

// ── The Set aside form ──

/** The values of the Set aside form. */
export interface SetAsideFormValues {
  reason: SetAsideReason
  /** Who or what, as typed; '' for none. Required for Something else. */
  note: string
  /** The return date, as the date field holds it; '' for none. */
  until: CalendarDate | ''
}

/** The form opened on a task that is not set aside: A professional, nothing else. */
export function newSetAsideForm(): SetAsideFormValues {
  return { reason: 'professional', note: '', until: '' }
}

/** The form opened from the note's Change: prefilled with the set-aside it changes. */
export function setAsideFormOf(aside: SetAsideRow): SetAsideFormValues {
  return { reason: aside.reason, note: aside.note ?? '', until: aside.until ?? '' }
}

/** The lead of the form: what setting the task aside means (doc/gui/tasks.md, "Set aside"). */
export function setAsideLead(taskName: string): string {
  return i18n._('{name} leaves “Do next” and moves to “Can\'t do yet”.', { name: taskName })
}

/**
 * Why the who-or-what field blocks the save: Something else needs one
 * (doc/gui/tasks.md, "Set aside"). The 100 characters at most are the field's
 * maxlength, and the backend refuses a longer note all the same.
 */
export function setAsideNoteError(form: SetAsideFormValues): string | null {
  if (form.reason === 'other' && form.note.trim() === '') return i18n._('Say what the task needs')
  return null
}

/**
 * Whether the form can be saved: who or what given where it is required, and
 * a return date after today when there is one ("until must be after today").
 */
export function canSaveSetAside(form: SetAsideFormValues, today: CalendarDate): boolean {
  if (setAsideNoteError(form) !== null) return false
  return form.until === '' || form.until > today
}

/** The first day a task can come back on: tomorrow, until being after today. */
export function firstReturnDate(today: CalendarDate): CalendarDate {
  const day = new Date(today + 'T00:00:00Z')
  day.setUTCDate(day.getUTCDate() + 1)
  return day.toISOString().substring(0, 10)
}

/**
 * The request the form saves. `since` is never sent: the backend keeps it
 * while the task is still set aside, and takes the request's today otherwise
 * (doc/data-model.md, "Set aside").
 */
export function toSetAsideInput(form: SetAsideFormValues): SetAsideInput {
  return {
    reason: form.reason,
    note: form.note.trim() || undefined,
    until: optionalApiDate(form.until),
  }
}

/** The four values a set-aside had, sent back as they were: Undo of Bring back (doc/data-model.md, "Set aside"). */
export function setAsideInputOfRow(aside: SetAsideRow): SetAsideInput {
  return {
    reason: aside.reason,
    note: aside.note,
    until: optionalApiDate(aside.until),
    since: toApiDate(aside.since),
  }
}

// ── The save and bring-back flows ──

/** The part of the generated TaskApi that Set aside and Bring back go through. */
export interface SetAsideApi {
  setTaskAside(req: { id: number, today: Date, setAsideInput: SetAsideInput }): Promise<Task>
  bringBackTask(req: { id: number, today: Date }): Promise<Task>
}

/** What a set-aside change resolves to: the reason it failed, or the task the API answers. */
export interface SetAsideResult {
  failure: string | null
  task: Task | null
}

/**
 * Sets the task aside, or changes its set-aside. Resolves to the task the API
 * answers, so the page updates without a reload, or to the reason the save
 * was refused, as the backend gives it.
 */
export async function saveSetAside(taskId: number, input: SetAsideInput, api: SetAsideApi): Promise<SetAsideResult> {
  try {
    const task = await api.setTaskAside({ id: taskId, today: apiToday(), setAsideInput: input })
    return { failure: null, task }
  } catch (err: unknown) {
    return { failure: await extractErrorMessage(err, i18n._('Failed to set the task aside')), task: null }
  }
}

/**
 * Brings a set-aside task back. Resolves to the task the API answers, or to
 * the reason it was refused, as the backend gives it.
 */
export async function bringBack(taskId: number, api: SetAsideApi): Promise<SetAsideResult> {
  try {
    const task = await api.bringBackTask({ id: taskId, today: apiToday() })
    return { failure: null, task }
  } catch (err: unknown) {
    return { failure: await extractErrorMessage(err, i18n._('Failed to bring the task back')), task: null }
  }
}

// ── The messages ──

/** What saving the form shows, with Undo (doc/gui/tasks.md, "Set aside"). */
export function setAsideMessage(): string {
  return i18n._('Set aside.')
}

/** What Bring back shows, with Undo (doc/gui/tasks.md, "Set aside"). */
export function bringBackMessage(): string {
  return i18n._('Back with your other tasks.')
}

// ── The Can't do yet page ──

/** The line under the page's title (doc/gui/tasks.md, "Can't do yet page"). */
export function setAsidePageIntro(): string {
  return i18n._('Each of these needs something first. They come back to “Do next” on their date, or when you bring them back.')
}

/** What the page shows when no task is set aside. */
export function nothingSetAsideText(): string {
  return i18n._('Nothing is set aside.')
}

/** One reason's section of the Can't do yet page. */
export interface SetAsideSection {
  reason: SetAsideReason
  heading: string
  tasks: TaskRow[]
}

/**
 * The sections of the Can't do yet page: one per reason that has tasks, in
 * the reasons' order, each in urgency order (doc/gui/tasks.md, "Can't do yet
 * page"; doc/data-model.md, "Ranking tasks by urgency"). A task not set aside
 * is in none.
 */
export function setAsideSections(tasks: readonly TaskRow[]): SetAsideSection[] {
  const sections: SetAsideSection[] = []
  for (const reason of SET_ASIDE_REASONS) {
    const ofReason = tasks.filter(t => t.setAside?.reason === reason).sort(byUrgency)
    if (ofReason.length > 0) {
      sections.push({ reason, heading: setAsideSectionHeading(reason), tasks: ofReason })
    }
  }
  return sections
}

/**
 * The line under a row's title on the Can't do yet page: its equipment, who
 * or what (the reason when there is none), and the return date, each only
 * when there is one (doc/gui/tasks.md, "Can't do yet page"). An equipment
 * name the list could not give is left out.
 */
export function setAsideRowSubtitle(aside: SetAsideRow, equipmentName: string, now: Date = new Date()): string {
  const who = aside.note || reasonLabel(aside.reason)
  const date = aside.until != null ? formatCalendarDate(aside.until, now) : ''
  if (equipmentName !== '' && date !== '') {
    return i18n._('{equipment} · {who} · back on {date}', { equipment: equipmentName, who, date })
  }
  if (equipmentName !== '') return i18n._('{equipment} · {who}', { equipment: equipmentName, who })
  if (date !== '') return i18n._('{who} · back on {date}', { who, date })
  return who
}

// ── Home's Can't do yet section ──

/** The title and subtitle of Home's Can't do yet section (doc/gui/dashboard.md, "Can't do yet"). */
export function cantDoYetTitle(): string {
  return i18n._("Can't do yet")
}

export function cantDoYetSubtitle(): string {
  return i18n._('Set aside until you have what they need.')
}

/** One tile of Home's Can't do yet section: a reason that has tasks, and how many. */
export interface CantDoYetTile {
  reason: SetAsideReason
  count: number
  /** "need a professional", "needs a part": what the tasks need, the verb agreeing with the count. */
  need: string
  /** "1 needs a professional", "3 need a part": the tile as it reads. */
  text: string
}

/**
 * The tiles of Home's Can't do yet section: one per reason that has tasks,
 * in the reasons' order (doc/gui/dashboard.md, "Can't do yet"). A task not
 * set aside is in none.
 */
export function cantDoYetTiles(tasks: readonly TaskRow[]): CantDoYetTile[] {
  const tiles: CantDoYetTile[] = []
  for (const reason of SET_ASIDE_REASONS) {
    const count = tasks.filter(t => t.setAside?.reason === reason).length
    if (count > 0) {
      const { need, text } = cantDoYetTileText(reason, count)
      tiles.push({ reason, count, need, text })
    }
  }
  return tiles
}

function cantDoYetTileText(reason: SetAsideReason, count: number): { need: string; text: string } {
  switch (reason) {
    case 'professional':
      return {
        need: i18n._('{count, plural, one {needs a professional} other {need a professional}}', { count }),
        text: i18n._('{count, plural, one {{amount} needs a professional} other {{amount} need a professional}}', counted(count)),
      }
    case 'part':
      return {
        need: i18n._('{count, plural, one {needs a part} other {need a part}}', { count }),
        text: i18n._('{count, plural, one {{amount} needs a part} other {{amount} need a part}}', counted(count)),
      }
    case 'moment':
      return {
        need: i18n._('{count, plural, one {needs the right moment} other {need the right moment}}', { count }),
        text: i18n._('{count, plural, one {{amount} needs the right moment} other {{amount} need the right moment}}', counted(count)),
      }
    case 'other':
      return {
        need: i18n._('{count, plural, one {needs something else} other {need something else}}', { count }),
        text: i18n._('{count, plural, one {{amount} needs something else} other {{amount} need something else}}', counted(count)),
      }
  }
}
