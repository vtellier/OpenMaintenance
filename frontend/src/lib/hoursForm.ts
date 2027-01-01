import { i18n } from '@lingui/core'
import { EquipmentHoursCorrectionInput } from '@generated/api/models/EquipmentHoursCorrectionInput'
import { EquipmentHoursInput } from '@generated/api/models/EquipmentHoursInput'
import { sameNumberText } from '@/lib/durationText'
import { extractErrorMessage, formatHours } from '@/lib/format'
import type { ReadingField } from '@/lib/readingChanged'
import { EquipmentRow } from '@/lib/rows'
import { ageSince } from '@/lib/timestamp'
import type { Timestamp } from '@/lib/timestamp'

// The two hour-meter forms: "Update hours", which only moves the reading up
// (or confirms it), and "Correct reading", the deliberate way to fix a wrong
// reading, the only one that can lower it (doc/gui/equipments.md; doc/data-model.md,
// "Hour-meter behavior").

// ── Correct reading ──

/**
 * The Corrected reading's prefill, from `?hours=` in the page's query string
 * (set by the "Reading in doubt" question): the number given, or null when
 * there is none or it is not a finite number.
 */
export function prefilledReading(search: string): number | null {
  const raw = new URLSearchParams(search).get('hours')
  if (raw == null || raw === '') return null
  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

/** Correct reading's "Current reading": the reading, or "No reading" when there is none. */
export function currentReadingText(hours: number | null | undefined): string {
  return hours == null ? i18n._('No reading') : formatHours(hours)
}

/** An hour-meter reading as typed, in every form that asks for one: null while the field is empty, never an invented 0. */
export function readingFromInput(raw: string): number | null {
  return raw === '' ? null : Number(raw)
}

/** Correct reading saves a reading of 0 or more; never an empty field. */
export function canCorrect(hours: number | null): hours is number {
  return hours != null && hours >= 0
}

/** The part of the generated EquipmentApi that Correct reading saves through. */
export interface HoursCorrector {
  correctEquipmentHours(req: { id: number, equipmentHoursCorrectionInput: EquipmentHoursCorrectionInput }): Promise<unknown>
}

/**
 * Sets the reading to this value, even below the current one. Resolves to
 * null on success, or to the reason it failed, as the backend gives it. Call
 * only when canCorrect.
 */
export async function saveCorrection(hours: number, equipmentId: number, api: HoursCorrector): Promise<string | null> {
  try {
    await api.correctEquipmentHours({ id: equipmentId, equipmentHoursCorrectionInput: { hours } })
    return null
  } catch (err: unknown) {
    return extractErrorMessage(err, i18n._('Failed to correct the reading'))
  }
}

// ── Update hours ──

export interface HoursUpdateValues {
  /** The reading now; null when there is none. */
  currentHours: number | null
  /** Null while the field is empty. */
  newHours: number | null
}

/** Update hours opens at the current reading, or empty when there is none. */
export function hoursUpdateFormOf(eq: Pick<EquipmentRow, 'hours'>): HoursUpdateValues {
  return { currentHours: eq.hours ?? null, newHours: eq.hours ?? null }
}

/**
 * The sentence Update hours shows with the Reading now field
 * (doc/gui/equipments.md, "Flow: Update hour-meter"): the current reading and
 * when it was taken, and that saving the same number confirms it. Null when
 * there is no reading: there is nothing to confirm yet.
 */
export function readingNowText(hours: number | null, hoursUpdatedAt: Timestamp): string | null {
  if (hours == null) return null
  return sameNumberText(formatHours(hours), ageSince(hoursUpdatedAt))
}

/**
 * Update hours saves a reading not below the current one: the same one
 * confirms it. A lower one goes through Correct reading. Never an empty field.
 */
export function canUpdateHours(form: HoursUpdateValues): form is HoursUpdateValues & { newHours: number } {
  return form.newHours != null && form.newHours >= (form.currentHours ?? 0)
}

/** Update hours' field, to read again just before the save (lib/readingChanged.ts): prefilled until `typed`. */
export function updateHoursFieldsOf(form: HoursUpdateValues, typed: boolean, equipmentId: number): ReadingField[] {
  return [{ equipmentId, shown: form.currentHours, typed }]
}

/** The part of the generated EquipmentApi that Update hours saves through. */
export interface HoursUpdater {
  updateEquipmentHours(req: { id: number, equipmentHoursInput: EquipmentHoursInput }): Promise<unknown>
}

/**
 * Saves the new reading. Resolves to null on success, or to the reason it
 * failed, as the backend gives it. Call only when canUpdateHours.
 */
export async function saveHoursUpdate(form: HoursUpdateValues & { newHours: number }, equipmentId: number, api: HoursUpdater): Promise<string | null> {
  try {
    await api.updateEquipmentHours({ id: equipmentId, equipmentHoursInput: { hours: form.newHours } })
    return null
  } catch (err: unknown) {
    return extractErrorMessage(err, i18n._('Failed to update hour meter'))
  }
}
