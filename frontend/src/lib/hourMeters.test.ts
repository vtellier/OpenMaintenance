import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import type { EquipmentHoursInput } from '@generated/api/models/EquipmentHoursInput'
import {
  READ_METERS_HINT, READ_METERS_TITLE, canSaveReadMeters, hourMetersDue,
  meterFieldLabel, meterMin, newReadMetersForm, newlyOverdueByHoursCount, readMetersButtonLabel, readMetersFieldsOf, readMetersMessage,
  saveReadMeters, withMeterReadings,
} from '@/lib/hourMeters'
import type { ReadMetersApi, ReadMetersValues } from '@/lib/hourMeters'
import type { EquipmentRow, TaskRow } from '@/lib/rows'

// The meters Home's Hour meters block reminds about, and its form, Read the
// hour meters (doc/gui/dashboard.md, "Hour meters"): the equipments due for a
// reading, one form for all of them. Pages only render what these rules give.

const NOW = new Date('2026-12-25T12:00:00.000Z')
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString()

const backendError = (message: string) => new ResponseError(new Response(JSON.stringify({ error: message }), { status: 400 }))

function equipment(fields: Partial<EquipmentRow> = {}): EquipmentRow {
  return {
    id: 1,
    name: 'Main engine',
    tracksHours: true,
    hours: 100,
    hoursUpdatedAt: daysAgo(12),
    ...fields,
  } as EquipmentRow
}

function task(fields: Partial<TaskRow> = {}): TaskRow {
  return { id: 1, equipmentId: 1, name: 'Impeller', ...fields } as TaskRow
}

describe('hourMetersDue', () => {
  it('holds the hour-tracked equipments in service whose reading is older than 7 days, oldest first', () => {
    const list = hourMetersDue([
      equipment({ id: 1, name: 'Fresh', hoursUpdatedAt: daysAgo(3) }),
      equipment({ id: 2, name: 'Oldest', hoursUpdatedAt: daysAgo(41) }),
      equipment({ id: 3, name: 'Stale', hoursUpdatedAt: daysAgo(12) }),
      equipment({ id: 4, name: 'No meter', tracksHours: false, hours: null, hoursUpdatedAt: undefined }),
      equipment({ id: 5, name: 'Out of service', hoursUpdatedAt: daysAgo(30), decommissionedAt: '2026-01-01' }),
      // Exactly 7 days old is not yet older than 7 days.
      equipment({ id: 6, name: 'Boundary', hoursUpdatedAt: daysAgo(7) }),
    ], [], NOW)
    expect(list.map(e => e.name)).toEqual(['Oldest', 'Stale'])
  })

  it('holds an equipment with no reading yet before the others, unless one of its tasks needs the reading', () => {
    const noReading = equipment({ id: 1, name: 'Tender outboard', hours: null, hoursUpdatedAt: undefined })
    const stale = equipment({ id: 2, name: 'Main engine', hoursUpdatedAt: daysAgo(12) })
    // No task needs the reading: the equipment is here, before the stale one.
    expect(hourMetersDue([stale, noReading], [], NOW).map(e => e.name)).toEqual(['Tender outboard', 'Main engine'])
    // One of its tasks lacks the reading: the block above covers it, not this one.
    const needing = [task({ equipmentId: 1, missing: ['hours_reading'], dueStatus: 'incomplete' })]
    expect(hourMetersDue([stale, noReading], needing, NOW).map(e => e.name)).toEqual(['Main engine'])
    // A task that lacks another value does not cover the reading.
    const otherMissing = [task({ equipmentId: 1, missing: ['date_baseline'], dueStatus: 'incomplete' })]
    expect(hourMetersDue([stale, noReading], otherMissing, NOW).map(e => e.name)).toEqual(['Tender outboard', 'Main engine'])
  })
})

describe('the age of a reading', () => {
  const label = (overrides: Parameters<typeof equipment>[0]) => meterFieldLabel(equipment({ name: 'Main engine', ...overrides }), NOW)

  it('reads no reading yet, then the age in days', () => {
    expect(label({ hours: null, hoursUpdatedAt: undefined })).toBe('Main engine, no reading yet')
    expect(label({ hoursUpdatedAt: daysAgo(41) })).toBe('Main engine, read 41 days ago')
    expect(label({ hoursUpdatedAt: daysAgo(1) })).toBe('Main engine, read 1 day ago')
  })

  it('reads the age in months past 60 days, as relativeTime does (doc/gui/design.md, "Dates and numbers")', () => {
    expect(label({ hoursUpdatedAt: daysAgo(60) })).toBe('Main engine, read 60 days ago')
    expect(label({ hoursUpdatedAt: daysAgo(61) })).toBe('Main engine, read 2 months ago')
    expect(label({ hoursUpdatedAt: daysAgo(95) })).toBe('Main engine, read 3 months ago')
  })
})

describe('readMetersButtonLabel', () => {
  it('reads Read it for one meter, Read them for several', () => {
    expect(readMetersButtonLabel(1)).toBe('Read it')
    expect(readMetersButtonLabel(2)).toBe('Read them')
  })
})

describe('the form', () => {
  it('is titled Read the hour meters, with its hint', () => {
    expect(READ_METERS_TITLE).toBe('Read the hour meters')
    expect(READ_METERS_HINT).toBe('Leave the number as it is when it has not run since.')
  })

  it('labels each field with the equipment and the age of its reading', () => {
    expect(meterFieldLabel(equipment({ name: 'Main engine', hoursUpdatedAt: daysAgo(12) }), NOW)).toBe('Main engine, read 12 days ago')
    expect(meterFieldLabel(equipment({ name: 'Tender outboard', hours: null, hoursUpdatedAt: undefined }), NOW)).toBe('Tender outboard, no reading yet')
  })

  it('opens prefilled with the current reading, never the total hours, and empty where there is none yet', () => {
    const form = newReadMetersForm([
      equipment({ id: 1, hours: 100 }),
      equipment({ id: 2, name: 'Tender outboard', hours: null, hoursUpdatedAt: undefined }),
    ])
    expect(form.readings).toEqual({ 1: '100', 2: '' })
  })

  it('cannot go lower than the current reading', () => {
    expect(meterMin(equipment({ hours: 100 }))).toBe(100)
    expect(meterMin(equipment({ hours: null }))).toBe(0)
  })
})

describe('canSaveReadMeters', () => {
  const list = [equipment({ id: 1, hours: 100 }), equipment({ id: 2, name: 'Beta', hours: 50 })]

  it('waits while no field holds a number', () => {
    expect(canSaveReadMeters({ readings: { 1: '', 2: '' } }, list)).toBe(false)
    expect(canSaveReadMeters(newReadMetersForm([equipment({ id: 1, hours: null })]), [equipment({ id: 1, hours: null })])).toBe(false)
  })

  it('saves as soon as one field holds a number, changed or not', () => {
    expect(canSaveReadMeters({ readings: { 1: '100', 2: '' } }, list)).toBe(true)
    expect(canSaveReadMeters({ readings: { 1: '120', 2: '50' } }, list)).toBe(true)
  })

  it('refuses a field lower than its current reading, and a field that is not a number', () => {
    expect(canSaveReadMeters({ readings: { 1: '90', 2: '60' } }, list)).toBe(false)
    expect(canSaveReadMeters({ readings: { 1: 'abc', 2: '60' } }, list)).toBe(false)
  })
})

describe('saveReadMeters', () => {
  const list = [equipment({ id: 1, hours: 100 }), equipment({ id: 2, name: 'Beta', hours: 50 })]

  function api(behavior: (id: number, hours: number) => void): ReadMetersApi & { calls: [number, number][] } {
    const calls: [number, number][] = []
    return {
      calls,
      updateEquipmentHours: async (req: { id: number; equipmentHoursInput: EquipmentHoursInput }) => {
        calls.push([req.id, req.equipmentHoursInput.hours])
        behavior(req.id, req.equipmentHoursInput.hours)
      },
    }
  }

  it('confirms every field that holds a number, changed or not, and skips the emptied ones', async () => {
    const fake = api(() => {})
    const result = await saveReadMeters({ readings: { 1: '100', 2: '' } }, list, fake)
    expect(fake.calls).toEqual([[1, 100]])
    expect(result).toEqual({ saved: 1, failures: [] })
  })

  it('saves each reading on its own: a refused one keeps its reason, the others are saved', async () => {
    const fake = api(id => { if (id === 1) throw backendError('hours cannot be lower than the current reading (200 h)') })
    const result = await saveReadMeters({ readings: { 1: '120', 2: '60' } }, list, fake)
    expect(fake.calls).toEqual([[1, 120], [2, 60]])
    expect(result.saved).toBe(1)
    expect(result.failures).toEqual([{ equipmentId: 1, reason: 'hours cannot be lower than the current reading (200 h)' }])
  })
})

describe('newlyOverdueByHoursCount: what the new readings made overdue', () => {
  const setAside = { reason: 'part', since: '2026-12-01' } as TaskRow['setAside']
  const overdueHours = (id: number) => task({ id, dueStatus: 'overdue', dueTrigger: 'hours', urgency: 1 })
  const okHours = (id: number) => task({ id, dueStatus: 'ok', dueTrigger: 'hours', urgency: 1 })

  it('counts the tasks newly in Do next, driven by their hours, compared by task id', () => {
    const before = [overdueHours(1), okHours(2), task({ id: 3, dueStatus: 'ok', dueTrigger: 'months', urgency: 1 })]
    const after = [
      overdueHours(1), // already in Do next: not new
      overdueHours(2), // newly overdue by hours: counted
      // Newly overdue, but by a date — a reading moves no date: not counted.
      task({ id: 3, dueStatus: 'overdue', dueTrigger: 'months', urgency: 1 }),
      // Set aside: not in Do next.
      task({ id: 4, dueStatus: 'overdue', dueTrigger: 'hours', urgency: 1, setAside }),
    ]
    expect(newlyOverdueByHoursCount(before, after)).toBe(1)
  })

  it('does not let a task that left Do next cancel one that entered it', () => {
    // The net count of Do next is zero, but one task entered it.
    expect(newlyOverdueByHoursCount([overdueHours(1), okHours(2)], [overdueHours(2)])).toBe(1)
  })

  it('is 0 when the readings made nothing overdue', () => {
    expect(newlyOverdueByHoursCount([overdueHours(1)], [overdueHours(1)])).toBe(0)
    expect(newlyOverdueByHoursCount([okHours(1)], [okHours(1)])).toBe(0)
    expect(newlyOverdueByHoursCount([], [])).toBe(0)
  })
})

describe('readMetersMessage', () => {
  it('reads Hour meter updated., then Hour meters updated.', () => {
    expect(readMetersMessage(1, 0)).toBe('Hour meter updated.')
    expect(readMetersMessage(2, 0)).toBe('Hour meters updated.')
  })

  it('adds how many more tasks are overdue when the new readings made them overdue', () => {
    expect(readMetersMessage(1, 1)).toBe('Hour meter updated. 1 more overdue.')
    expect(readMetersMessage(2, 2)).toBe('Hour meters updated. 2 more overdue.')
  })
})

describe('the readings to check before Read the hour meters saves (#352)', () => {
  const engine = equipment({ id: 1, hours: 5000 })
  const winch = equipment({ id: 2, name: 'Winch', hours: 40 })
  const tender = equipment({ id: 3, name: 'Tender', hours: null })

  it('are the fields that hold a number, typed once the user changed them; an empty one left alone sends nothing', () => {
    const form = newReadMetersForm([engine, winch, tender])
    expect(readMetersFieldsOf({ readings: { ...form.readings, 2: '45' } }, [engine, winch, tender], { 2: true })).toEqual([
      { equipmentId: 1, shown: 5000, typed: false },
      { equipmentId: 2, shown: 40, typed: true },
    ])
  })

  it('puts the readings read again in the changed fields, empty when there is none any more', () => {
    const form: ReadMetersValues = { readings: { 1: '5000', 2: '45' } }
    expect(withMeterReadings(form, [1], { 1: { hours: 500 }, 2: { hours: 44 } })).toEqual({ readings: { 1: '500', 2: '45' } })
    expect(withMeterReadings(form, [1], { 1: { hours: null } })).toEqual({ readings: { 1: '', 2: '45' } })
  })
})
