import { i18n } from '@lingui/core'
import { compareCalendarDates } from '@/lib/calendar-date'
import type { CalendarDate } from '@/lib/calendar-date'
import { formatCalendarDate, formatHours } from '@/lib/locale'
import type { InterventionRow } from '@/lib/rows'

// Hour-meter replacements: the exceptional interventions with a new counter's
// first reading (doc/data-model.md, "Hour-meter replacement"). The server
// owns their rules and computes total hours; these functions only tell which
// interventions are replacements, and which one ends a day's counter period.

type ReplacementFields = Pick<InterventionRow, 'equipmentId' | 'date' | 'meterStart'>

/** Whether an intervention is an hour-meter replacement: it has a new counter's first reading, 0 included. */
export function isReplacement(inv: Pick<InterventionRow, 'meterStart'>): boolean {
  return inv.meterStart != null
}

/** The equipment's replacements, oldest first. */
export function replacementsOf<I extends ReplacementFields>(interventions: I[], equipmentId: number | null | undefined): I[] {
  return interventions
    .filter(inv => isReplacement(inv) && inv.equipmentId === equipmentId)
    .sort((a, b) => compareCalendarDates(a.date, b.date))
}

/** The equipments with a replacement: only theirs show total hours. */
export function replacedEquipmentIds(interventions: ReplacementFields[]): ReadonlySet<number> {
  return new Set(interventions.flatMap(inv => (isReplacement(inv) && inv.equipmentId != null ? [inv.equipmentId] : [])))
}

/**
 * The replacement that ends the counter period a day is in, or null when the
 * counter in use that day is still the one in use now (or there is no date).
 * The day of a replacement is on the new counter.
 */
export function replacementAfter<I extends ReplacementFields>(interventions: I[], equipmentId: number | null | undefined, date: CalendarDate | '' | null | undefined): I | null {
  if (!date) return null
  return replacementsOf(interventions, equipmentId).find(r => compareCalendarDates(r.date, date) > 0) ?? null
}

/** The hint under Hours when the counter in use on the date was replaced since; null otherwise. */
export function counterHint(interventions: (ReplacementFields & Pick<InterventionRow, 'hoursAt'>)[], equipmentId: number | null, date: CalendarDate | ''): string | null {
  const end = replacementAfter(interventions, equipmentId, date)
  if (end == null) return null
  return i18n._('Reading of the hour meter in use on that date, replaced on {date} at {hours}.', {
    date: formatCalendarDate(end.date),
    hours: formatHours(end.hoursAt),
  })
}
