import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { ResponseError } from '@generated/api/runtime'
import {
  canSave, dateAfterToday, deleteIntervention, doubtLeftByEdit, equipmentChoices, formTitle, hoursFieldLabel, hoursLabel, hoursWarning, InterventionDeleter, InterventionFormValues, isExpiryTask, prefill, readingFieldsOf, readingHint, save,
  selectEquipment, showsHours, taskChoices, toRequest, whatWasDoneMode, whatWasDoneText, withExceptional, withReadingNow,
} from '@/lib/interventionForm'
import type { InterventionRow } from '@/lib/rows'

const engine = { id: 1, name: 'Engine', tracksHours: true, hours: 120 }
const trailer = { id: 2, name: 'Trailer', tracksHours: false }
const oilChange = { id: 10, name: 'Oil change', equipmentId: 1 }
const greaseHubs = { id: 11, name: 'Grease hubs', equipmentId: 2 }
// An expiry task: each part fitted carries its own expiry date (#99).
const co2Cartridge = { id: 12, name: 'Replace CO2 cartridge', equipmentId: 2, kind: 'expiry' as const }
const newGenerator = { id: 3, name: 'Generator', tracksHours: true } // tracks hours, no reading yet
const generatorService = { id: 13, name: 'Generator service', equipmentId: 3 }
const ctx = { equipments: [engine, trailer, newGenerator], tasks: [oilChange, greaseHubs, co2Cartridge, generatorService] }

describe('prefill', () => {
  it('editing a standard intervention keeps its equipment and values', () => {
    const form = prefill({
      edit: {
        id: 7, taskId: 10, equipmentId: 1, date: '2026-05-03', hoursAt: 110,
        location: 'Marina', performedBy: 'Self', comments: 'ok',
      },
    }, ctx)

    expect(form).toMatchObject({
      editId: 7, equipmentId: 1, taskId: 10, isExceptional: false, exceptionalLabel: '',
      date: '2026-05-03', hours: 110, location: 'Marina', performedBy: 'Self', comments: 'ok',
    })
  })

  it('editing a standard intervention takes the equipment from its task when the intervention has none', () => {
    const form = prefill({ edit: { id: 7, taskId: 10, date: '2026-05-03' } }, ctx)

    expect(form.equipmentId).toBe(1)
  })

  it("editing an intervention on an expiry task keeps the part's expiry date", () => {
    const form = prefill({ edit: { id: 8, taskId: 12, equipmentId: 2, date: '2026-05-03', expiryDate: '2031-04-30' } }, ctx)

    expect(form.expiryDate).toBe('2031-04-30')
  })

  it('editing an intervention on an interval task has no expiry date', () => {
    expect(prefill({ edit: { id: 7, taskId: 10, equipmentId: 1, date: '2026-05-03' } }, ctx).expiryDate).toBe('')
  })

  it('editing an intervention logged without a reading leaves the reading empty', () => {
    const form = prefill({ edit: { id: 7, taskId: 10, equipmentId: 1, date: '2026-05-03' } }, ctx)

    expect(form.hours).toBeNull()
  })

  describe('a new log', () => {
    afterEach(() => { vi.useRealTimers() })

    it('from an equipment defaults to today and its current reading', () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-06-22T12:00:00')) // local noon

      const form = prefill({ new: { equipmentId: 1 } }, ctx)

      expect(form).toEqual({
        editId: null, equipmentId: 1, taskId: null, isExceptional: false, exceptionalLabel: '',
        date: '2026-06-22', hours: 120, hoursCurrent: true, expiryDate: '', location: '', performedBy: '', comments: '',
      })
    })

    it('on an equipment that does not track hours has no reading', () => {
      expect(prefill({ new: { equipmentId: 2 } }, ctx).hours).toBeNull()
    })

    it("Done on a task selects its equipment and the task, and defaults to today and the equipment's current reading", () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-06-22T12:00:00')) // local noon

      const form = prefill({ done: { taskId: 10 } }, ctx)

      expect(form).toEqual({
        editId: null, equipmentId: 1, taskId: 10, isExceptional: false, exceptionalLabel: '',
        date: '2026-06-22', hours: 120, hoursCurrent: true, expiryDate: '', location: '', performedBy: '', comments: '',
      })
    })

    it('Done on a task of an equipment that does not track hours has no reading', () => {
      expect(prefill({ done: { taskId: 11 } }, ctx)).toMatchObject({ equipmentId: 2, taskId: 11, hours: null })
    })

    it('Done on an expiry task starts with no expiry date', () => {
      expect(prefill({ done: { taskId: 12 } }, ctx)).toMatchObject({ equipmentId: 2, taskId: 12, expiryDate: '' })
    })

    it('from an equipment that tracks hours but has no reading yet leaves the reading empty', () => {
      expect(prefill({ new: { equipmentId: 3 } }, ctx).hours).toBeNull()
    })

    it('Done on a task of an equipment with no reading yet leaves the reading empty, never invented', () => {
      expect(prefill({ done: { taskId: 13 } }, ctx)).toMatchObject({ equipmentId: 3, taskId: 13, hours: null })
    })
  })
})

const standard: InterventionFormValues = {
  editId: null, equipmentId: 1, taskId: 10, isExceptional: false, exceptionalLabel: '',
  date: '2026-05-03', hours: 120, expiryDate: '', location: '', performedBy: '', comments: '',
}
const expiry: InterventionFormValues = {
  ...standard, equipmentId: 2, taskId: 12, hours: null, expiryDate: '2031-04-30',
}
const exceptional: InterventionFormValues = {
  ...standard, taskId: null, isExceptional: true, exceptionalLabel: 'Replaced impeller',
}

describe('canSave', () => {
  it.each<[string, InterventionFormValues, boolean]>([
    ['a standard intervention with a task and a date', standard, true],
    ['without a date', { ...standard, date: '' }, false],
    ['a standard intervention without a task', { ...standard, taskId: null }, false],
    ['an exceptional intervention with a label', exceptional, true],
    ['an exceptional intervention without a label', { ...exceptional, exceptionalLabel: '  ' }, false],
    ['an exceptional intervention without an equipment', { ...exceptional, equipmentId: null }, false],
    ['an intervention on an expiry task with an expiry date', expiry, true],
    ['an intervention on an expiry task without an expiry date', { ...expiry, expiryDate: '' }, false],
    ['an intervention on an expiry task with an expiry date already past', { ...expiry, expiryDate: '2020-01-01' }, true],
    ['Done on an expiry task before the expiry date is entered', prefill({ done: { taskId: 12 } }, ctx), false],
  ])('%s', (_name, form, expected) => {
    expect(canSave(form, ctx)).toBe(expected)
  })

  it('refuses a date after the user\'s today, and takes today (#307)', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-06-22T12:00:00')) // local noon
      expect(canSave({ ...standard, date: '2026-06-23' }, ctx)).toBe(false)
      expect(canSave({ ...exceptional, date: '2026-06-23' }, ctx)).toBe(false)
      expect(canSave({ ...standard, date: '2026-06-22' }, ctx)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('dateAfterToday', () => {
  it('is true from tomorrow on, and false for today, the past and an empty field', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-06-22T12:00:00')) // local noon
      expect(dateAfterToday({ date: '2026-06-23' })).toBe(true)
      expect(dateAfterToday({ date: '2026-06-22' })).toBe(false)
      expect(dateAfterToday({ date: '2025-12-31' })).toBe(false)
      expect(dateAfterToday({ date: '' })).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('isExpiryTask', () => {
  it('is true for a standard intervention on an expiry task only', () => {
    expect(isExpiryTask(expiry, ctx)).toBe(true)
    expect(isExpiryTask(standard, ctx)).toBe(false)
    expect(isExpiryTask({ ...expiry, taskId: null }, ctx)).toBe(false)
    expect(isExpiryTask({ ...expiry, isExceptional: true }, ctx)).toBe(false)
  })
})

describe('toRequest', () => {
  const may3 = new Date('2026-05-03T00:00:00Z') // a date goes out as UTC midnight of the day

  it('a standard intervention sends its task, the reading and the trimmed details', () => {
    const req = toRequest({ ...standard, location: ' Marina ', performedBy: ' Self ', comments: '  ' }, ctx)

    expect(req).toEqual({
      id: undefined,
      interventionInput: {
        taskId: 10, date: may3, hoursAt: 120,
        location: 'Marina', performedBy: 'Self', comments: undefined,
      },
    })
  })

  it('sends exactly the day picked, in every timezone', () => {
    for (const day of ['2026-05-13', '2026-03-29', '2026-10-25', '2025-12-31', '2024-02-29']) {
      const sent = toRequest({ ...standard, date: day }, ctx).interventionInput.date
      // The generated client writes a `format: date` field as toISOString().substring(0, 10).
      expect(sent.toISOString().substring(0, 10)).toBe(day)
    }
  })

  it('sends a reading of 0 when the equipment tracks hours', () => {
    expect(toRequest({ ...standard, hours: 0 }, ctx).interventionInput.hoursAt).toBe(0)
  })

  it('sends no reading when the field is empty', () => {
    expect(toRequest({ ...standard, hours: null }, ctx).interventionInput.hoursAt).toBeUndefined()
  })

  it('sends no reading when the equipment does not track hours', () => {
    expect(toRequest({ ...standard, equipmentId: 2, hours: 50 }, ctx).interventionInput.hoursAt).toBeUndefined()
  })

  // Issue #324 review: an edit whose equipment no longer tracks hours hides
  // the reading field, and the save must still send the stored reading back —
  // the PUT replaces the whole row, so omitting it would erase it.
  it('an edit sends the stored reading back once the equipment no longer tracks hours', () => {
    const untracked = { ...ctx, equipments: ctx.equipments.map(e => (e.id === 1 ? { ...e, tracksHours: false } : e)) }
    const form = prefill({ edit: { id: 7, taskId: 10, equipmentId: 1, date: '2026-05-03', hoursAt: 110 } }, untracked)

    expect(showsHours(form, untracked)).toBe(false)
    expect(toRequest(form, untracked).interventionInput.hoursAt).toBe(110)
  })

  it('an exceptional intervention sends its equipment and label instead of a task', () => {
    const req = toRequest({ ...exceptional, exceptionalLabel: ' Replaced impeller ' }, ctx)

    expect(req.interventionInput).toEqual({
      equipmentId: 1, exceptionalLabel: 'Replaced impeller', date: may3, hoursAt: 120,
      location: undefined, performedBy: undefined, comments: undefined,
    })
  })

  it('a task marked done sends its task, the date, the reading and the details entered', () => {
    const form = { ...prefill({ done: { taskId: 10 } }, ctx), date: '2026-05-03' as const, performedBy: ' Self ', comments: 'ok' }

    expect(toRequest(form, ctx)).toEqual({
      id: undefined,
      interventionInput: {
        taskId: 10, date: may3, hoursAt: 120,
        location: undefined, performedBy: 'Self', comments: 'ok',
      },
    })
  })

  it('a new log on an equipment with no reading yet, saved untouched, sends no reading', () => {
    const form = { ...prefill({ new: { equipmentId: 3 } }, ctx), taskId: 13 }

    expect(toRequest(form, ctx).interventionInput.hoursAt).toBeUndefined()
  })

  it('a task marked done on an equipment with no reading yet, saved untouched, sends no reading', () => {
    const form = prefill({ done: { taskId: 13 } }, ctx)

    expect(toRequest(form, ctx).interventionInput.hoursAt).toBeUndefined()
  })

  it('a task marked done with its reading cleared sends no reading', () => {
    const form = { ...prefill({ done: { taskId: 10 } }, ctx), hours: null }

    expect(toRequest(form, ctx).interventionInput.hoursAt).toBeUndefined()
  })

  it('an intervention on an expiry task sends the expiry date as a calendar date', () => {
    expect(toRequest(expiry, ctx).interventionInput).toEqual({
      taskId: 12, date: may3, hoursAt: undefined, expiryDate: new Date('2031-04-30T00:00:00Z'),
      location: undefined, performedBy: undefined, comments: undefined,
    })
  })

  it('an expiry task marked done sends the expiry date entered', () => {
    const form = { ...prefill({ done: { taskId: 12 } }, ctx), expiryDate: '2031-04-30' as const }

    expect(toRequest(form, ctx).interventionInput).toMatchObject({ taskId: 12, expiryDate: new Date('2031-04-30T00:00:00Z') })
  })

  it('sends no expiry date for an interval task, even one left from another task', () => {
    expect(toRequest({ ...standard, expiryDate: '2031-04-30' }, ctx).interventionInput.expiryDate).toBeUndefined()
  })

  it('sends no expiry date for an exceptional intervention', () => {
    expect(toRequest({ ...exceptional, expiryDate: '2031-04-30' }, ctx).interventionInput.expiryDate).toBeUndefined()
  })

  it('an edit targets the intervention being edited', () => {
    expect(toRequest({ ...standard, editId: 7 }, ctx).id).toBe(7)
  })
})

describe('save', () => {
  function fakeApi(fail?: Response) {
    const calls: unknown[] = []
    const answer = async (req: unknown) => {
      calls.push(req)
      if (fail) throw new ResponseError(fail)
      return {}
    }
    return { calls, api: { createIntervention: answer, updateIntervention: answer } }
  }

  it('logs a new intervention', async () => {
    const { api, calls } = fakeApi()

    expect(await save(standard, ctx, 'our-boat', api)).toBeNull()
    expect(calls).toEqual([{ slug: 'our-boat', interventionInput: toRequest(standard, ctx).interventionInput }])
  })

  it('updates the intervention being edited', async () => {
    const { api, calls } = fakeApi()
    const edit = { ...standard, editId: 7 }

    expect(await save(edit, ctx, 'our-boat', api)).toBeNull()
    expect(calls).toEqual([{ id: 7, interventionInput: toRequest(edit, ctx).interventionInput }])
  })

  it("returns the backend's reason when the save is refused", async () => {
    const { api } = fakeApi(new Response(JSON.stringify({ error: 'intervention date cannot be in the future' }), { status: 400 }))

    expect(await save(standard, ctx, 'our-boat', api)).toBe('intervention date cannot be in the future')
  })

  it('returns a generic reason when the backend gives none', async () => {
    const { api } = fakeApi(new Response('oops', { status: 500 }))

    expect(await save(standard, ctx, 'our-boat', api)).toBe('Failed to save job')
  })
})

describe('selectEquipment', () => {
  it("clears the task and prefills the new equipment's current reading", () => {
    const form = prefill({ new: { equipmentId: null } }, ctx)
    form.taskId = 10

    selectEquipment(form, 1, ctx)

    expect(form).toMatchObject({ equipmentId: 1, taskId: null, hours: 120 })
  })

  it('clears the reading for an equipment that does not track hours', () => {
    const form = prefill({ new: { equipmentId: 1 } }, ctx)

    selectEquipment(form, 2, ctx)

    expect(form).toMatchObject({ equipmentId: 2, hours: null })
  })

  it('leaves the reading empty for an equipment that tracks hours but has no reading yet', () => {
    const form = prefill({ new: { equipmentId: 1 } }, ctx)

    selectEquipment(form, 3, ctx)

    expect(form).toMatchObject({ equipmentId: 3, hours: null })
    expect(toRequest({ ...form, taskId: 13 }, ctx).interventionInput.hoursAt).toBeUndefined()
  })

  // Issue #324 review: on an edit, Change to another equipment and back must
  // not leave the equipment's current reading in place of the stored one.
  describe('on an edit', () => {
    const winch = { id: 4, name: 'Winch', tracksHours: true, hours: 300 }
    const editCtx = { ...ctx, equipments: [...ctx.equipments, winch] }

    it('restores the stored reading when the job\'s own equipment is picked again', () => {
      const form = prefill({ edit: { id: 7, taskId: 10, equipmentId: 1, date: '2026-05-03', hoursAt: 110 } }, editCtx)

      selectEquipment(form, 4, editCtx)
      expect(form).toMatchObject({ equipmentId: 4, hours: 300 })

      selectEquipment(form, 1, editCtx)
      expect(form).toMatchObject({ equipmentId: 1, hours: 110 })
    })

    it('restores an empty reading when the job was logged without one', () => {
      const form = prefill({ edit: { id: 7, taskId: 10, equipmentId: 1, date: '2026-05-03' } }, editCtx)

      selectEquipment(form, 4, editCtx)
      selectEquipment(form, 1, editCtx)

      expect(form.hours).toBeNull()
    })

    it('keeps prefilling the current reading on a new log', () => {
      const form = prefill({ new: { equipmentId: 1 } }, editCtx)

      selectEquipment(form, 4, editCtx)
      selectEquipment(form, 1, editCtx)

      expect(form.hours).toBe(120)
    })
  })
})

// Issue #113: the equipment picker still offers decommissioned equipments, so
// past work on them can be logged, marked and after the ones in service
// (doc/gui/interventions.md, "Fields").
describe('the reading to check before the save (#352)', () => {
  const replacement = prefill({ replacement: { equipmentId: 1 } }, ctx)

  it('is the current reading the form put in the field and the user left: a replacement, another equipment picked on an edit', () => {
    expect(readingFieldsOf(replacement)).toEqual([{ equipmentId: 1, shown: 120, typed: false }])
    const edit = prefill({ edit: { id: 7, equipmentId: 2, exceptionalLabel: 'Fixed', date: '2026-04-24' } as InterventionRow }, ctx)
    const moved = { ...edit }
    selectEquipment(moved, 1, ctx)
    expect(readingFieldsOf(moved)).toEqual([{ equipmentId: 1, shown: 120, typed: false }])
  })

  it('is none once typed, nor for the reading a job was logged with, nor without a reading', () => {
    expect(readingFieldsOf({ ...replacement, hours: 130, hoursCurrent: false })).toEqual([])
    expect(readingFieldsOf(prefill({ edit: { id: 7, equipmentId: 1, hoursAt: 90 } as InterventionRow }, ctx))).toEqual([])
    expect(readingFieldsOf(prefill({ replacement: { equipmentId: 3 } }, ctx))).toEqual([])
  })

  it('leaves the field holding the reading read again, still as prefilled', () => {
    expect(withReadingNow(replacement, 80)).toMatchObject({ hours: 80, hoursCurrent: true })
    expect(withReadingNow(replacement, null)).toMatchObject({ hours: null, hoursCurrent: false })
  })
})

describe('equipmentChoices', () => {
  it('lists the equipments in service first, then the decommissioned ones, marked', () => {
    expect(equipmentChoices([
      { id: 1, name: 'Old dinghy', decommissionedAt: '2024-09-30' },
      { id: 2, name: 'Main engine' },
      { id: 3, name: 'Bow thruster', decommissionedAt: '2025-03-01' },
      { id: 4, name: 'Anchor windlass', decommissionedAt: '' },
    ])).toEqual([
      { id: 2, label: 'Main engine' },
      { id: 4, label: 'Anchor windlass' },
      { id: 1, label: 'Old dinghy (out of service)' },
      { id: 3, label: 'Bow thruster (out of service)' },
    ])
  })
})

describe('formTitle', () => {
  it('reads "Edit this job" for a job being edited, "Log work" otherwise', () => {
    expect(formTitle({ editId: 7 })).toBe('Edit this job')
    expect(formTitle({ editId: null })).toBe('Log work')
  })

  it('reads "Edit the hour meter replacement" or "Hour meter replaced" in replacement mode', () => {
    expect(formTitle({ editId: 7, replacement: { meterStart: 0 } })).toBe('Edit the hour meter replacement')
    expect(formTitle({ editId: null, replacement: { meterStart: 0 } })).toBe('Hour meter replaced')
  })
})

// The edit form shows what was done as text, with Change to pick another
// task, equipment or one-off repair (doc/gui/interventions.md, "Edit past
// work"); a replacement's text cannot change, it cannot move
// (doc/gui/interventions.md, "Hour-meter replacement mode").
describe('whatWasDoneMode', () => {
  it('shows the pickers on a new log, the text with Change on an edit', () => {
    expect(whatWasDoneMode({ editId: null })).toBe('pickers')
    expect(whatWasDoneMode({ editId: 7 })).toBe('changeable')
  })

  it('fixes the text on an hour-meter replacement, new or edited', () => {
    expect(whatWasDoneMode({ editId: null, replacement: { meterStart: 0 } })).toBe('fixed')
    expect(whatWasDoneMode({ editId: 7, replacement: { meterStart: null } })).toBe('fixed')
  })
})

describe('whatWasDoneText', () => {
  it('reads the equipment and the task', () => {
    expect(whatWasDoneText({ equipmentId: 1, taskId: 10, isExceptional: false }, ctx)).toBe('Engine · Oil change')
  })

  it('reads the equipment and one-off repair on a one-off repair', () => {
    expect(whatWasDoneText({ equipmentId: 1, taskId: null, isExceptional: true }, ctx)).toBe('Engine · one-off repair')
  })

  it('reads the equipment alone on a replacement', () => {
    expect(whatWasDoneText({ equipmentId: 1, taskId: null, isExceptional: true, replacement: { meterStart: 0 } }, ctx)).toBe('Engine')
  })

  it('omits what is unknown', () => {
    expect(whatWasDoneText({ equipmentId: null, taskId: 10, isExceptional: false }, ctx)).toBe('Oil change')
    expect(whatWasDoneText({ equipmentId: 99, taskId: null, isExceptional: false }, ctx)).toBe('')
  })
})

// The reading field's label: Hours on a new log, Hour meter on an edit
// (doc/gui/interventions.md, "Edit past work"), the old counter's last
// reading on a replacement (doc/gui/interventions.md, "Hour-meter
// replacement mode").
describe('hoursLabel', () => {
  it('reads Hours on a new log, Hour meter on an edit', () => {
    expect(hoursLabel({ editId: null })).toBe('Hours')
    expect(hoursLabel({ editId: 7 })).toBe('Hour meter')
  })

  it("reads Old counter's last reading on a replacement, new or edited", () => {
    expect(hoursLabel({ editId: null, replacement: { meterStart: 0 } })).toBe("Old counter's last reading")
    expect(hoursLabel({ editId: 7, replacement: { meterStart: 0 } })).toBe("Old counter's last reading")
  })
})

describe('taskChoices', () => {
  it("offers the tasks of the equipment picked, in the order given", () => {
    expect(taskChoices({ equipmentId: 2 }, ctx.tasks)).toEqual([greaseHubs, co2Cartridge])
  })

  it('offers none until an equipment is picked', () => {
    expect(taskChoices({ equipmentId: null }, ctx.tasks)).toEqual([])
  })
})

describe('showsHours', () => {
  it('asks for a reading when the equipment picked tracks hours, with or without one yet', () => {
    expect(showsHours({ equipmentId: 1 }, ctx)).toBe(true)
    expect(showsHours({ equipmentId: 3 }, ctx)).toBe(true)
  })

  it('does not for an equipment without an hour-meter, an unknown one, or none', () => {
    expect(showsHours({ equipmentId: 2 }, ctx)).toBe(false)
    expect(showsHours({ equipmentId: 99 }, ctx)).toBe(false)
    expect(showsHours({ equipmentId: null }, ctx)).toBe(false)
  })
})

// A reading lower than the equipment's current one is allowed, and warned
// about inline under Hours with the spec's words (doc/gui/interventions.md,
// "Step 2: details", 3).
describe('hoursWarning', () => {
  it("warns when the reading entered is lower than the equipment's current one", () => {
    expect(hoursWarning({ equipmentId: 1, hours: 100 }, ctx)).toBe(
      'Lower than the current 120\u00a0h. The equipment keeps its reading.',
    )
  })

  it('a reading of 0 is a reading: it warns too when the equipment has one', () => {
    expect(hoursWarning({ equipmentId: 1, hours: 0 }, ctx)).toBe(
      'Lower than the current 120\u00a0h. The equipment keeps its reading.',
    )
  })

  it('does not when the reading matches or exceeds the current one', () => {
    expect(hoursWarning({ equipmentId: 1, hours: 120 }, ctx)).toBeNull()
    expect(hoursWarning({ equipmentId: 1, hours: 150 }, ctx)).toBeNull()
  })

  it('does not when no reading is entered', () => {
    expect(hoursWarning({ equipmentId: 1, hours: null }, ctx)).toBeNull()
  })

  it('does not when the equipment tracks hours but has no reading yet', () => {
    expect(hoursWarning({ equipmentId: 3, hours: 50 }, ctx)).toBeNull()
  })

  it('does not for an equipment that does not track hours, an unknown one, or none picked', () => {
    expect(hoursWarning({ equipmentId: 2, hours: 50 }, ctx)).toBeNull()
    expect(hoursWarning({ equipmentId: 99, hours: 50 }, ctx)).toBeNull()
    expect(hoursWarning({ equipmentId: null, hours: 50 }, ctx)).toBeNull()
  })
})

// The hint under the reading field when it holds today's reading on a date in
// the past (doc/gui/interventions.md, "Step 2: details", 3); issue #324
// review: it was missing from the intervention form.
describe('readingHint', () => {
  const now = '2026-06-22'

  it('asks what the counter showed that day on a past date over an untouched current reading', () => {
    expect(readingHint({ ...standard, date: '2026-06-20', hoursCurrent: true }, now)).toBe('This is today\'s reading. What did it show that day?')
  })

  it('is not there on today\'s date, an empty one, an edited field, or no reading', () => {
    const form = { ...standard, date: '2026-06-20', hoursCurrent: true }
    expect(readingHint({ ...form, date: now }, now)).toBeNull()
    expect(readingHint({ ...form, date: '' }, now)).toBeNull()
    expect(readingHint({ ...form, hoursCurrent: false }, now)).toBeNull()
    expect(readingHint({ ...form, hours: null }, now)).toBeNull()
  })

  it('is never there on an edit\'s stored reading, even one equal to the current', () => {
    const stored = prefill({ edit: { id: 7, taskId: 10, equipmentId: 1, date: '2026-06-20', hoursAt: 120 } }, ctx)
    expect(stored.hours).toBe(120) // equal to the engine's current reading
    expect(readingHint(stored, now)).toBeNull()
  })

  it('shows once Change picks another equipment on a past date, and goes back on the job\'s own', () => {
    const winch = { id: 4, name: 'Winch', tracksHours: true, hours: 300 }
    const editCtx = { ...ctx, equipments: [...ctx.equipments, winch] }
    const form = prefill({ edit: { id: 7, taskId: 10, equipmentId: 1, date: '2026-06-20', hoursAt: 110 } }, editCtx)

    selectEquipment(form, 4, editCtx)
    expect(readingHint(form, now)).toBe('This is today\'s reading. What did it show that day?')

    selectEquipment(form, 1, editCtx)
    expect(readingHint(form, now)).toBeNull()
  })

  it('is not there in replacement mode', () => {
    expect(readingHint({ ...standard, date: '2026-06-20', hoursCurrent: true, replacement: { meterStart: 0 } }, now)).toBeNull()
  })
})

describe('withExceptional', () => {
  it('checking the switch clears the task and keeps the label', () => {
    const form = { ...prefill({ done: { taskId: 10 } }, ctx), exceptionalLabel: 'Kept' }

    expect(withExceptional(form, true)).toMatchObject({ isExceptional: true, taskId: null, exceptionalLabel: 'Kept' })
    expect(form).toMatchObject({ isExceptional: false, taskId: 10 })
  })

  it('unchecking it clears the label and keeps the task', () => {
    const form = { ...prefill({ new: { equipmentId: 1 } }, ctx), isExceptional: true, exceptionalLabel: 'Replaced impeller', taskId: 10 }

    expect(withExceptional(form, false)).toMatchObject({ isExceptional: false, exceptionalLabel: '', taskId: 10 })
  })
})

// The reading the edit or the delete may leave in doubt (doc/gui/interventions.md,
// "Reading in doubt"); readingDoubt.test.ts covers the rule itself.
describe('doubtLeftByEdit', () => {
  const logged = { id: 7, taskId: 10, equipmentId: 1, date: '2026-05-03', hoursAt: 120 }
  const doubtCtx = { ...ctx, interventions: [logged] }

  it('an edit that lowers the reading the equipment has leaves it in doubt', () => {
    const source = { edit: logged }
    const form = { ...prefill(source, ctx), hours: 100 }

    expect(doubtLeftByEdit(source, form, doubtCtx)).toEqual({ equipmentId: 1, equipmentName: 'Engine', reading: 120, suggested: 100 })
  })

  it('an edit that keeps the reading leaves no doubt', () => {
    const source = { edit: logged }

    expect(doubtLeftByEdit(source, prefill(source, ctx), doubtCtx)).toBeNull()
  })

  it('a new log never does', () => {
    const source = { new: { equipmentId: 1 } }

    expect(doubtLeftByEdit(source, { ...prefill(source, ctx), hours: 0, taskId: 10 }, doubtCtx)).toBeNull()
  })
})

describe('save without an answer (#342)', () => {
  const dropped = { createIntervention: async () => { throw new Error('network') }, updateIntervention: async () => { throw new Error('network') } }

  it('says no answer came when the job may have been saved: a new one, an edit and an hour-meter replacement', async () => {
    const message = 'No answer from the server. Check the history before saving again.'
    const replacement = prefill({ replacement: { equipmentId: 1 } }, ctx)

    expect(await save(standard, ctx, 'our-boat', dropped)).toBe(message)
    expect(await save({ ...standard, editId: 7 }, ctx, 'our-boat', dropped)).toBe(message)
    expect(await save(replacement, ctx, 'our-boat', dropped)).toBe(message)
  })
})

describe('deleteIntervention', () => {
  function fakeApi(failure?: Error) {
    const calls: { id: number }[] = []
    const api: InterventionDeleter = {
      async deleteIntervention(req) {
        calls.push(req)
        if (failure) throw failure
      },
    }
    return { api, calls }
  }
  const logged = { id: 7, taskId: 10, equipmentId: 1, hoursAt: 120 }
  const doubtCtx = { ...ctx, interventions: [logged] }

  it('deletes the intervention, and resolves to the doubt it leaves on the reading, from the data before the delete', async () => {
    const { api, calls } = fakeApi()

    expect(await deleteIntervention(logged, doubtCtx, api)).toEqual({
      doubt: { equipmentId: 1, equipmentName: 'Engine', reading: 120, suggested: null },
    })
    expect(calls).toEqual([{ id: 7 }])
  })

  it('resolves to no doubt when the intervention did not record the current reading', async () => {
    const { api } = fakeApi()

    expect(await deleteIntervention({ ...logged, hoursAt: 100 }, doubtCtx, api)).toEqual({ doubt: null })
  })

  it('resolves to "Failed to delete job", whatever the backend says', async () => {
    const response = new Response(JSON.stringify({ error: 'database is locked' }), { status: 500 })
    const { api } = fakeApi(new ResponseError(response))

    expect(await deleteIntervention(logged, doubtCtx, api)).toEqual({ error: 'Failed to delete job' })
  })
})

describe('the form texts resolve when called, so a language change changes them', () => {
  const FR = {
    'Edit this job': 'Modifier ce job',
    'Log work': 'Enregistrer du travail',
    'Edit the hour meter replacement': 'Modifier le remplacement du compteur horaire',
    'Hour meter replaced': 'Compteur horaire remplacé',
    'Hours': 'Heures',
    'Hour meter': 'Compteur horaire',
    "Old counter's last reading": 'Dernière lecture de l’ancien compteur',
    "Old counter's last reading *": 'Dernière lecture de l’ancien compteur *',
    'one-off repair': 'réparation ponctuelle',
    '{equipment} · one-off repair': '{equipment} · réparation ponctuelle',
    'Lower than the current {hours}. The equipment keeps its reading.':
      'Inférieur à la lecture actuelle {hours}. L’équipement garde sa lecture.',
    'No answer from the server. Check the history before saving again.':
      'Pas de réponse du serveur. Vérifiez l’historique avant de réenregistrer.',
    'Failed to save job': 'Échec de l’enregistrement du job',
    'Failed to delete job': 'Échec de la suppression du job',
  }

  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: FR })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('resolves the form title in the language in use', () => {
    expect(formTitle({ editId: 7 })).toBe('Modifier ce job')
    expect(formTitle({ editId: null })).toBe('Enregistrer du travail')
    expect(formTitle({ editId: 7, replacement: { meterStart: 0 } })).toBe('Modifier le remplacement du compteur horaire')
    expect(formTitle({ editId: null, replacement: { meterStart: 0 } })).toBe('Compteur horaire remplacé')
  })

  it('resolves the reading field labels in the language in use', () => {
    expect(hoursLabel({ editId: null })).toBe('Heures')
    expect(hoursLabel({ editId: 7 })).toBe('Compteur horaire')
    expect(hoursLabel({ editId: null, replacement: { meterStart: 0 } })).toBe('Dernière lecture de l’ancien compteur')
    expect(hoursFieldLabel({ editId: null, replacement: { meterStart: 0 } })).toBe('Dernière lecture de l’ancien compteur *')
    expect(hoursFieldLabel({ editId: 7 })).toBe('Compteur horaire')
  })

  it('resolves what was done on a one-off repair as one message', () => {
    expect(whatWasDoneText({ equipmentId: 1, taskId: null, isExceptional: true }, ctx)).toBe('Engine · réparation ponctuelle')
    expect(whatWasDoneText({ equipmentId: null, taskId: null, isExceptional: true }, ctx)).toBe('réparation ponctuelle')
  })

  it('resolves the hours warning with its value inside', () => {
    expect(hoursWarning({ equipmentId: 1, hours: 100 }, ctx))
      .toBe('Inférieur à la lecture actuelle 120\u00a0h. L’équipement garde sa lecture.')
  })

  it('resolves the save and delete failures in the language in use', async () => {
    const dropped = {
      createIntervention: async () => { throw new Error('network') },
      updateIntervention: async () => { throw new Error('network') },
    }
    expect(await save(standard, ctx, 'our-boat', dropped)).toBe('Pas de réponse du serveur. Vérifiez l’historique avant de réenregistrer.')
    const refused = {
      createIntervention: async () => { throw new ResponseError(new Response('oops', { status: 500 })) },
      updateIntervention: async () => { throw new ResponseError(new Response('oops', { status: 500 })) },
    }
    expect(await save(standard, ctx, 'our-boat', refused)).toBe('Échec de l’enregistrement du job')
    const api: InterventionDeleter = { deleteIntervention: async () => { throw new Error('network') } }
    expect(await deleteIntervention({ id: 7, taskId: 10, equipmentId: 1, hoursAt: 120 }, { ...ctx, interventions: [] }, api))
      .toEqual({ error: 'Échec de la suppression du job' })
  })
})
