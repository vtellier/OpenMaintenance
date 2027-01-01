import { i18n } from '@lingui/core'
import type { Equipment } from '@generated/api/models/Equipment'
import { formatHours } from '@/lib/format'
import { fromApiTimestamp } from '@/lib/timestamp'
import type { IsoTimestamp } from '@/lib/timestamp'
import { signedOutOr } from '@/lib/writeFailure'

// The rule of saving over a reading that changed elsewhere (doc/gui/
// interventions.md, "Saving"). A form prefills a field with the equipment's
// reading; left untouched, it must not send that value once the reading has
// been corrected or raised in another tab or on another device. So just
// before the save, the equipments are read again. Pages only render the rule.

/** The part of the generated EquipmentApi that reads an equipment again. */
export interface ReadingReader {
  getEquipment(req: { id: number }): Promise<Pick<Equipment, 'hours' | 'hoursUpdatedAt'>>
}

/** An hour-meter field of a form that is about to save. */
export interface ReadingField {
  equipmentId: number
  /** The equipment's reading as the form has it, the one an untouched field holds; null when there is none. */
  shown: number | null
  /** Whether the user typed in the field: what was typed is saved as typed. */
  typed: boolean
}

/** An equipment's reading as read again, with when it was taken. */
export interface ReadingNow {
  hours: number | null
  hoursUpdatedAt?: IsoTimestamp
}

export type ReadingCheck =
  | { kind: 'read', readings: Record<number, ReadingNow>, changed: number[] }
  /** An equipment could not be read: nothing is to be saved. */
  | { kind: 'failed', reason: string }

/**
 * Reads the fields' equipments again, and tells which untouched fields hold a
 * reading that is no longer the equipment's.
 */
export async function checkReadings(fields: ReadingField[], api: ReadingReader): Promise<ReadingCheck> {
  const readings: Record<number, ReadingNow> = {}
  if (!fields.some(f => !f.typed)) return { kind: 'read', readings, changed: [] }
  try {
    await Promise.all(fields.map(async field => {
      const now = await api.getEquipment({ id: field.equipmentId })
      readings[field.equipmentId] = { hours: now.hours ?? null, hoursUpdatedAt: fromApiTimestamp(now.hoursUpdatedAt) }
    }))
  } catch (err: unknown) {
    return {
      kind: 'failed',
      reason: signedOutOr(err, i18n._('Could not check the hour meter, so nothing was saved. Try again.')),
    }
  }
  const changed = fields.filter(f => !f.typed && readings[f.equipmentId].hours !== f.shown).map(f => f.equipmentId)
  return { kind: 'read', readings, changed }
}

/**
 * The note under a field whose reading changed elsewhere: it now holds the new
 * one, and nothing was saved. `opened` is what the user opened.
 */
export function readingChangedNote(hours: number | null, opened: 'page' | 'form'): string {
  if (hours === null) {
    return opened === 'page'
      ? i18n._('The reading was removed since you opened this page. Check it, then save again.')
      : i18n._('The reading was removed since you opened this form. Check it, then save again.')
  }
  const values = { hours: formatHours(hours) }
  return opened === 'page'
    ? i18n._('The reading changed to {hours} since you opened this page. Check it, then save again.', values)
    : i18n._('The reading changed to {hours} since you opened this form. Check it, then save again.', values)
}

/** The notes of a stopped save, by equipment, one under each changed field. */
export function changedNotes(
  changed: readonly number[],
  readings: Record<number, ReadingNow>,
  opened: 'page' | 'form',
): Record<number, string> {
  return Object.fromEntries(changed.map(id => [id, readingChangedNote(readings[id].hours, opened)]))
}

/** The equipments with the readings read again, as the fields and their warnings then show them. */
export function withReadings<E extends { id?: number, hours?: number | null }>(
  equipments: E[],
  readings: Record<number, ReadingNow>,
): E[] {
  return equipments.map(eq => (eq.id != null && eq.id in readings ? { ...eq, ...readings[eq.id] } : eq))
}
