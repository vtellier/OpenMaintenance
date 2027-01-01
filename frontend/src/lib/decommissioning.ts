import { i18n } from '@lingui/core'
import { Equipment } from '@generated/api/models/Equipment'
import type { CalendarDate } from '@/lib/calendar-date'
import { formatCalendarDate } from '@/lib/locale'

// Decommissioned equipment (doc/data-model.md, "Decommissioning"): an
// equipment no longer in service, kept for its history. Its tasks are never
// due; the API leaves their due fields out.

/** An equipment whose decommissioning date pages hold as a calendar date. */
export type DecommissionableEquipment = { decommissionedAt?: CalendarDate | null }

/** Whether the equipment has left service: it has a decommissioning date. */
export function isDecommissioned(equipment: DecommissionableEquipment): boolean {
  return equipment.decommissionedAt != null && equipment.decommissionedAt !== ''
}

/** The line an out-of-service equipment shows where its name stands: "Out of service since Mar 3, 2024". */
export function outOfServiceSinceText(equipment: DecommissionableEquipment, now: Date = new Date()): string {
  return i18n._('Out of service since {date}', { date: formatCalendarDate(equipment.decommissionedAt, now) })
}

/** How many of the equipments are decommissioned: the count "Show decommissioned (2)" gives. */
export function decommissionedCount(equipments: DecommissionableEquipment[]): number {
  return equipments.filter(isDecommissioned).length
}

/** Names an equipment in a picker: an out-of-service one is marked, e.g. "Old dinghy (out of service)". */
export function equipmentLabel(equipment: Pick<Equipment, 'name'> & DecommissionableEquipment): string {
  const name = equipment.name ?? ''
  return isDecommissioned(equipment) ? i18n._('{name} (out of service)', { name }) : name
}

/**
 * Whether the edit form can save this decommissioning date: none ('', in
 * service), or one neither after today nor before the date of commissioning
 * (the same day is allowed). Dates are 'YYYY-MM-DD', which compare in
 * calendar order.
 */
export function decommissioningDateAllowed(decommissionedAt: CalendarDate | '', commissionedAt: CalendarDate | '', today: CalendarDate): boolean {
  if (decommissionedAt === '') return true
  if (decommissionedAt > today) return false
  return commissionedAt === '' || decommissionedAt >= commissionedAt
}
