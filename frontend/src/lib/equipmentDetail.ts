import { Equipment } from '@generated/api/models/Equipment'
import { DecommissionableEquipment, isDecommissioned } from '@/lib/decommissioning'
import { responseOf } from '@/lib/format'
import { spacePath } from '@/lib/spaceAddress'
import { isHoursVeryStale, Timestamp } from '@/lib/timestamp'

// Equipment detail (doc/gui/equipments.md, "Equipment detail"): its tabs, and
// what its header and its Info tab say. Pages only render them.

/**
 * A tab of Equipment detail, as its URL names it: '' for Maintenance program, the default
 * (`/s/<slug>/equipments/:id`), then `/history`, `/documents` and `/info`. Each tab is
 * a page load of its own: the tab is kept in the URL, nowhere else.
 */
export type DetailTab = '' | 'history' | 'documents' | 'info'

const TABS: { tab: DetailTab; label: string }[] = [
  { tab: '', label: 'Maintenance program' },
  { tab: 'history', label: 'History' },
  { tab: 'documents', label: 'Documents' },
  { tab: 'info', label: 'Info' },
]

/** The tab links, in order: each one's label, its URL, and its class (`active` on the tab shown). */
export function detailTabs(slug: string, equipmentId: number, current: DetailTab): { tab: DetailTab; label: string; href: string; className: string }[] {
  return TABS.map(({ tab, label }) => ({
    tab,
    label,
    href: spacePath(slug, '/equipments/' + equipmentId + (tab ? '/' + tab : '')),
    className: 'sub-tab' + (current === tab ? ' active' : ''),
  }))
}

/**
 * The class of the header's "• updated …" text: emphasized once the reading
 * is very stale, never on a decommissioned equipment, as on the list's card.
 */
export function detailHoursClassName(eq: DecommissionableEquipment & { hoursUpdatedAt?: Timestamp }): string {
  return !isDecommissioned(eq) && isHoursVeryStale(eq.hoursUpdatedAt) ? 'very-stale' : ''
}

/** The Info tab's description: "None" when there is none. */
export function descriptionText(eq: Pick<Equipment, 'description'>): string {
  return eq.description || 'None'
}

/** The Info tab's hour-meter line: "Enabled" or "Disabled". */
export function hourMeterText(eq: Pick<Equipment, 'tracksHours'>): string {
  return eq.tracksHours ? 'Enabled' : 'Disabled'
}

/**
 * What an equipment page says when the equipment could not be read: it does
 * not exist or is not in one of the account's spaces (the server answers 404
 * for both), or the load failed.
 */
export function equipmentLoadError(err: unknown): string {
  return responseOf(err)?.status === 404 ? 'Equipment not found.' : 'Failed to load equipment'
}
