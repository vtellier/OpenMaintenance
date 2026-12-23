import { Equipment } from '@generated/api/models/Equipment'
import { Task } from '@generated/api/models/Task'
import { CalendarDate } from '@/lib/calendar-date'
import { isReplacement, replacementAfter, replacementsOf } from '@/lib/meterReplacement'
import { InterventionRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'

// Whether to ask the user to keep or correct an equipment's hour-meter reading
// after an intervention is deleted or edited, and what to prefill the
// correction with (doc/data-model.md, "Reading in doubt"). Deleting or editing
// an intervention never lowers the reading by itself.

export type InterventionReading = Pick<InterventionRow, 'id' | 'taskId' | 'equipmentId' | 'date' | 'hoursAt' | 'meterStart'>

export interface ReadingDoubtContext {
  equipments: Pick<Equipment, 'id' | 'name' | 'tracksHours' | 'hours'>[]
  tasks: Pick<Task, 'id' | 'equipmentId'>[]
  /** The interventions as they were before the change. */
  interventions: InterventionReading[]
}

/** An intervention deleted, or edited to another equipment, reading or date (none given: the date is unchanged). */
export type ReadingChange =
  | { deleted: InterventionReading }
  | { edited: InterventionReading, to: { equipmentId: number | null | undefined, hoursAt: number | null | undefined, date?: CalendarDate } }

export interface ReadingDoubt {
  equipmentId: number
  equipmentName: string
  /** The current reading, the one the intervention recorded. */
  reading: number
  /**
   * What "Correct reading" is prefilled with: the highest reading left on the
   * equipment's interventions of the counter in use now, else that counter's
   * first reading; null when there is neither. After its latest replacement is
   * gone, the old counter's last reading.
   */
  suggested: number | null
  /** The change removed the replacement that started the counter in use now. */
  replacement?: true
}

/**
 * After the equipment's latest hour-meter replacement is saved: whether its
 * reading was taken on the new counter (doc/data-model.md, "Which counter the
 * reading is on").
 */
export interface CounterQuestion {
  equipmentId: number
  equipmentName: string
  /** The current reading; null when there is none. */
  reading: number | null
  /** The new counter's first reading. */
  meterStart: number
  /** The day the counter was replaced. */
  date: CalendarDate
}

/** What to ask about an equipment's reading once a change is saved. */
export type ReadingQuestion = ReadingDoubt | CounterQuestion

export function isCounterQuestion(question: ReadingQuestion): question is CounterQuestion {
  return 'meterStart' in question
}

function equipmentOf(inv: InterventionReading, ctx: ReadingDoubtContext): number | null {
  if (inv.equipmentId != null) return inv.equipmentId
  return ctx.tasks.find(t => t.id === inv.taskId)?.equipmentId ?? null
}

/**
 * The doubt a change leaves on the reading of the intervention's equipment, or
 * null when there is none: the equipment tracks hours, the intervention
 * recorded its current reading, no longer does after the change, and no other
 * intervention left on the equipment recorded it. Only readings of the counter
 * in use now count, and a replacement's own reading never does; but once the
 * latest replacement is deleted, or moved before another one, the counter
 * before it is back in use and the reading is in doubt whatever it is.
 */
export function readingDoubt(change: ReadingChange, ctx: ReadingDoubtContext): ReadingDoubt | null {
  const before = 'deleted' in change ? change.deleted : change.edited
  const equipmentId = equipmentOf(before, ctx)
  const eq = ctx.equipments.find(e => e.id === equipmentId)
  if (eq?.id == null || !eq.tracksHours || eq.hours == null) return null
  const onCounterNow = (date: CalendarDate | undefined) => replacementAfter(ctx.interventions, eq.id, date) == null

  if (isReplacement(before)) {
    if (!onCounterNow(before.date)) return null
    const others = ctx.interventions.filter(inv => inv.id !== before.id)
    if ('edited' in change && replacementAfter(others, eq.id, change.to.date ?? before.date) == null) return null
    return { equipmentId: eq.id, equipmentName: eq.name ?? '', reading: eq.hours, suggested: before.hoursAt ?? null, replacement: true }
  }
  if (before.hoursAt == null || before.hoursAt !== eq.hours || !onCounterNow(before.date)) return null

  // The reading the intervention carries on that counter after the change.
  const after = 'edited' in change && change.to.equipmentId === eq.id && onCounterNow(change.to.date ?? before.date)
    ? (change.to.hoursAt ?? null)
    : null
  if (after != null && after >= before.hoursAt) return null

  const left = ctx.interventions
    .filter(inv => inv.id !== before.id && equipmentOf(inv, ctx) === eq.id && inv.hoursAt != null && !isReplacement(inv) && onCounterNow(inv.date))
    .map(inv => inv.hoursAt as number)
  // Another intervention still recorded the current reading: it is backed.
  if (left.includes(eq.hours)) return null
  if (after != null) left.push(after)

  return {
    equipmentId: eq.id,
    equipmentName: eq.name ?? '',
    reading: eq.hours,
    suggested: left.length > 0 ? Math.max(...left) : (replacementsOf(ctx.interventions, eq.id).at(-1)?.meterStart ?? null),
  }
}

/**
 * The doubt, checked against the equipments reloaded once the change is
 * saved: null unless the equipment still tracks hours and its fresh reading
 * still equals the one in doubt. A page left open while the reading changed
 * elsewhere would otherwise ask about a reading the equipment no longer has.
 */
export function stillInDoubt(
  doubt: ReadingDoubt | null,
  fresh: Pick<Equipment, 'id' | 'tracksHours' | 'hours'>[],
): ReadingDoubt | null {
  if (doubt == null) return null
  const eq = fresh.find(e => e.id === doubt.equipmentId)
  return eq?.tracksHours && eq.hours === doubt.reading ? doubt : null
}

/**
 * The question, checked against the equipments reloaded once the change is
 * saved: a doubt as stillInDoubt; which counter the reading is on, with the
 * fresh reading, while it is not the new counter's first one.
 */
export function stillAsked(
  question: ReadingQuestion | null,
  fresh: Pick<Equipment, 'id' | 'tracksHours' | 'hours'>[],
): ReadingQuestion | null {
  if (question == null || !isCounterQuestion(question)) return stillInDoubt(question, fresh)
  const eq = fresh.find(e => e.id === question.equipmentId)
  if (!eq?.tracksHours || eq.hours === question.meterStart) return null
  return { ...question, reading: eq.hours ?? null }
}

/** The "Correct reading" page for the doubt, prefilled with its suggestion. */
export function correctReadingHref(slug: string, doubt: ReadingDoubt): string {
  const href = spacePath(slug, '/equipments/' + doubt.equipmentId + '/edit/hours/correct')
  return doubt.suggested == null ? href : href + '?hours=' + doubt.suggested
}
