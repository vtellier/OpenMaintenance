import { i18n } from '@lingui/core'
import type { Equipment } from '@generated/api/models/Equipment'
import type { Task } from '@generated/api/models/Task'

// Incomplete: a value only the user can give is missing (doc/data-model.md,
// "Incomplete"; ADR 0010). The API names what is missing, on a task and on an
// equipment; this module says it in words, and how to fill it in. Pages only
// render.

/** A code of the API's `missing`, on a task. */
export type MissingValue = NonNullable<Task['missing']>[number]

type MissingTask = Pick<Task, 'dueStatus' | 'missing'>
type MissingEquipment = Pick<Equipment, 'missing'>

function lackText(code: MissingValue): string {
  switch (code) {
    case 'expiry_date': return i18n._('no expiry date')
    case 'date_baseline': return i18n._('never done, no in-service date')
    case 'hours_reading': return i18n._('no hour meter reading')
  }
}

/** Everything an incomplete task lacks, in the API's order: "never done, no in-service date · no hour meter reading". */
export function missingText(task: Pick<Task, 'missing'>): string {
  return (task.missing ?? []).map(lackText).join(' · ')
}

/** Whether the equipment itself lacks its hour-meter reading. Never when it is decommissioned: the API then names nothing. */
export function lacksReading(eq: MissingEquipment): boolean {
  return eq.missing?.includes('hours_reading') ?? false
}

/** Whether a months task lacks its starting point, which the equipment's date of commissioning gives. */
export function lacksCommissioningDate(tasks: MissingTask[]): boolean {
  return tasks.some(t => t.missing?.includes('date_baseline'))
}

/** What the hour-meter spot reads while there is no reading. */
export function noReadingText(): string {
  return i18n._('No reading yet')
}

/** Whether the hour-meter has no reading, in service or not. */
export function hasNoReading(eq: Pick<Equipment, 'tracksHours' | 'hours'>): boolean {
  return eq.tracksHours === true && eq.hours == null
}

/** The part of the edit form's address that opens it at the date of commissioning. */
export const COMMISSIONED_AT_HASH = '#commissioned-at'

/** The part of the edit form's address that opens it at the out-of-service date. */
export const DECOMMISSIONED_AT_HASH = '#decommissioned-at'
