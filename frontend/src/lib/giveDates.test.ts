import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import type { EquipmentHoursInput } from '@generated/api/models/EquipmentHoursInput'
import type { InterventionInput } from '@generated/api/models/InterventionInput'
import type { TaskInput } from '@generated/api/models/TaskInput'
import {
  GIVE_DATES_HINT, NEVER_DONE_LABEL, NEVER_DONE_LINK_TEXT, STARTING_POINT_COMMENT,
  asksMeterNow, canSaveGiveDates, completedTasks, giveDatesButtonLabel, giveDatesMessage, giveDatesTitle,
  neverDoneHref, newGiveDatesForm, saveGivenDates, taskDateFields,
} from '@/lib/giveDates'
import type { GiveDatesApi, GiveDatesValues } from '@/lib/giveDates'
import type { EquipmentRow, TaskRow } from '@/lib/rows'

// The rules of the Give the missing dates form (doc/gui/tasks.md, "Give the
// missing dates"; doc/data-model.md, "Incomplete"). One form for one or
// several incomplete tasks. Pages only render them.

const TODAY = '2026-12-24'

const backendError = (message: string) => new ResponseError(new Response(JSON.stringify({ error: message }), { status: 400 }))

function task(fields: Partial<TaskRow> = {}): TaskRow {
  return { id: 1, equipmentId: 10, name: 'Engine oil & filter change', kind: 'interval', monthsInterval: 12, dueStatus: 'incomplete', ...fields } as TaskRow
}

function equipment(fields: Partial<EquipmentRow> = {}): EquipmentRow {
  return { id: 10, name: 'Main engine', tracksHours: false, ...fields } as EquipmentRow
}

function form(fields: Partial<GiveDatesValues> = {}): GiveDatesValues {
  return { ...newGiveDatesForm(), ...fields }
}

describe('the button that opens the form', () => {
  it('reads Give a date for one task, Give dates for several', () => {
    expect(giveDatesButtonLabel([task({ missing: ['date_baseline'] })])).toBe('Give a date')
    expect(giveDatesButtonLabel([task({ missing: ['date_baseline'] }), task({ id: 2, missing: ['expiry_date'] })])).toBe('Give dates')
  })

  it('reads Give the reading when only readings are missing', () => {
    expect(giveDatesButtonLabel([task({ missing: ['hours_reading'] })])).toBe('Give the reading')
    expect(giveDatesButtonLabel([task({ missing: ['hours_reading'] }), task({ id: 2, missing: ['hours_reading'] })])).toBe('Give the reading')
  })

  it('reads Give a date when a date is missing besides a reading', () => {
    expect(giveDatesButtonLabel([task({ missing: ['date_baseline', 'hours_reading'] })])).toBe('Give a date')
  })
})

describe('the form title and hint', () => {
  it('titles one task with its name, several with When were they last done?', () => {
    expect(giveDatesTitle([task()])).toBe('Engine oil & filter change')
    expect(giveDatesTitle([task(), task({ id: 2, name: 'Raw-water pump impeller' })])).toBe('When were they last done?')
  })

  it('hints that a rough date is enough and the unknown ones stay on the list', () => {
    expect(GIVE_DATES_HINT).toBe("A rough date is enough. Leave empty the ones you don't know, they stay on the list.")
  })
})

describe('the fields a task shows', () => {
  it('asks Last done for a missing date baseline', () => {
    expect(taskDateFields(task({ missing: ['date_baseline'] }), equipment())).toEqual({ lastDone: true, atHours: false, expiryDate: false })
  })

  it('asks At how many hours besides, for a task with an hours interval on an equipment that tracks hours', () => {
    const t = task({ missing: ['date_baseline'], hoursInterval: 100 })
    expect(taskDateFields(t, equipment({ tracksHours: true }))).toEqual({ lastDone: true, atHours: true, expiryDate: false })
  })

  it('does not ask At how many hours when the equipment does not track hours', () => {
    const t = task({ missing: ['date_baseline'], hoursInterval: 100 })
    expect(taskDateFields(t, equipment({ tracksHours: false }))).toEqual({ lastDone: true, atHours: false, expiryDate: false })
  })

  it('asks the expiry date printed on it for a missing expiry date', () => {
    const t = task({ kind: 'expiry', monthsInterval: undefined, missing: ['expiry_date'] })
    expect(taskDateFields(t, equipment())).toEqual({ lastDone: false, atHours: false, expiryDate: true })
  })

  it('asks no date field for a missing reading alone: the reading is asked per equipment', () => {
    const t = task({ missing: ['hours_reading'], hoursInterval: 100 })
    expect(taskDateFields(t, equipment({ tracksHours: true }))).toEqual({ lastDone: false, atHours: false, expiryDate: false })
  })
})

describe('the Hour meter now field, once per equipment', () => {
  it('shows for an equipment one of the tasks lacks the reading of', () => {
    const tasks = [task({ missing: ['hours_reading'] }), task({ id: 2, missing: ['date_baseline'] })]
    expect(asksMeterNow(tasks, 10)).toBe(true)
    expect(asksMeterNow(tasks, 11)).toBe(false)
  })

  it('shows once when two tasks of the equipment lack the reading', () => {
    const tasks = [task({ missing: ['hours_reading'] }), task({ id: 2, missing: ['hours_reading'] })]
    expect(asksMeterNow(tasks, 10)).toBe(true)
  })
})

describe('Never done?', () => {
  it('leads to the equipment edit form at In service since', () => {
    expect(NEVER_DONE_LABEL).toBe('Never done?')
    expect(NEVER_DONE_LINK_TEXT).toBe('Give the date the equipment entered service instead')
    expect(neverDoneHref('my-space', 10)).toBe('/s/my-space/equipments/10/edit#commissioned-at')
  })
})

describe('when the form can be saved', () => {
  const tasks = [task({ missing: ['date_baseline'] })]
  const equipments = [equipment()]

  it('cannot be saved while every field is empty', () => {
    expect(canSaveGiveDates(form(), tasks, equipments, TODAY)).toBe(false)
  })

  it('can be saved as soon as one value is given', () => {
    expect(canSaveGiveDates(form({ lastDone: { 1: '2026-12-01' } }), tasks, equipments, TODAY)).toBe(true)
    const expiryTask = [task({ kind: 'expiry', monthsInterval: undefined, missing: ['expiry_date'] })]
    expect(canSaveGiveDates(form({ expiryDate: { 1: '2027-06-30' } }), expiryTask, equipments, TODAY)).toBe(true)
    const readingTasks = [task({ missing: ['hours_reading'], hoursInterval: 100 })]
    const readingEquipments = [equipment({ tracksHours: true })]
    expect(canSaveGiveDates(form({ meterNow: { 10: '480' } }), readingTasks, readingEquipments, TODAY)).toBe(true)
  })

  it('cannot be saved on a Last done after today', () => {
    expect(canSaveGiveDates(form({ lastDone: { 1: '2026-12-25' } }), tasks, equipments, TODAY)).toBe(false)
    expect(canSaveGiveDates(form({ lastDone: { 1: TODAY } }), tasks, equipments, TODAY)).toBe(true)
  })

  it('cannot be saved on At how many hours alone, which rides along with a Last done', () => {
    const t = [task({ missing: ['date_baseline'], hoursInterval: 100 })]
    const eqs = [equipment({ tracksHours: true })]
    expect(canSaveGiveDates(form({ atHours: { 1: '480' } }), t, eqs, TODAY)).toBe(false)
    expect(canSaveGiveDates(form({ lastDone: { 1: '2026-12-01' }, atHours: { 1: '480' } }), t, eqs, TODAY)).toBe(true)
  })

  it('cannot be saved while a task has hours but no date, which would drop them', () => {
    const t = [task({ missing: ['date_baseline', 'hours_reading'], hoursInterval: 100 })]
    const eqs = [equipment({ tracksHours: true })]
    expect(canSaveGiveDates(form({ atHours: { 1: '420' }, meterNow: { 10: '500' } }), t, eqs, TODAY)).toBe(false)
    expect(canSaveGiveDates(form({ atHours: { 1: '' }, meterNow: { 10: '500' } }), t, eqs, TODAY)).toBe(true)
    expect(canSaveGiveDates(form({ lastDone: { 1: '2026-12-01' }, atHours: { 1: '420' }, meterNow: { 10: '500' } }), t, eqs, TODAY)).toBe(true)
  })
})

describe('saveGivenDates', () => {
  interface Call { name: string; arg: unknown }

  function fakeApi(fail?: (call: Call) => Error | null) {
    const calls: Call[] = []
    const record = (name: string) => async (arg: unknown) => {
      const call = { name, arg }
      calls.push(call)
      const error = fail?.(call) ?? null
      if (error !== null) throw error
      return {}
    }
    const api: GiveDatesApi = {
      createIntervention: record('createIntervention') as (req: { slug: string; interventionInput: InterventionInput }) => Promise<unknown>,
      updateTask: record('updateTask') as (req: { id: number; today: Date; taskInput: TaskInput }) => Promise<unknown>,
      updateEquipmentHours: record('updateEquipmentHours') as (req: { id: number; equipmentHoursInput: EquipmentHoursInput }) => Promise<unknown>,
    }
    return { api, calls }
  }

  it('saves a Last done as an intervention with the Starting point comment', async () => {
    const { api, calls } = fakeApi()
    const t = task({ missing: ['date_baseline'] })
    const result = await saveGivenDates(form({ lastDone: { 1: '2026-12-01' } }), [t], [equipment()], 'my-space', api)
    expect(result).toEqual({ filled: [{ taskId: 1, code: 'date_baseline' }], failures: [] })
    expect(calls).toEqual([{
      name: 'createIntervention',
      arg: {
        slug: 'my-space',
        interventionInput: { taskId: 1, date: new Date('2026-12-01T00:00:00Z'), hoursAt: undefined, comments: STARTING_POINT_COMMENT },
      },
    }])
    expect(STARTING_POINT_COMMENT).toBe('Starting point.')
  })

  it('sends the hours given at the Last done, when the field shows', async () => {
    const { api, calls } = fakeApi()
    const t = task({ missing: ['date_baseline'], hoursInterval: 100 })
    const eqs = [equipment({ tracksHours: true })]
    const result = await saveGivenDates(form({ lastDone: { 1: '2026-12-01' }, atHours: { 1: '480' } }), [t], eqs, 'my-space', api)
    expect(result.filled).toEqual([{ taskId: 1, code: 'date_baseline' }])
    expect(calls[0].arg).toMatchObject({ interventionInput: { taskId: 1, hoursAt: 480 } })
  })

  it('credits the reading an intervention with hours at raises, which fills hours_reading too', async () => {
    const { api } = fakeApi()
    const t = task({ missing: ['date_baseline', 'hours_reading'], hoursInterval: 100 })
    const eqs = [equipment({ tracksHours: true })]
    const result = await saveGivenDates(form({ lastDone: { 1: '2026-12-01' }, atHours: { 1: '480' } }), [t], eqs, 'my-space', api)
    expect(result.filled).toEqual([
      { taskId: 1, code: 'date_baseline' },
      { taskId: 1, code: 'hours_reading' },
    ])
  })

  it('saves an expiry date as the task current expiry date, with the task own values', async () => {
    const { api, calls } = fakeApi()
    const t = task({ kind: 'expiry', monthsInterval: undefined, description: 'Check the cylinder', missing: ['expiry_date'] })
    const result = await saveGivenDates(form({ expiryDate: { 1: '2027-06-30' } }), [t], [equipment()], 'my-space', api)
    expect(result).toEqual({ filled: [{ taskId: 1, code: 'expiry_date' }], failures: [] })
    expect(calls).toEqual([{
      name: 'updateTask',
      arg: {
        id: 1,
        today: expect.any(Date),
        taskInput: {
          equipmentId: 10,
          name: 'Engine oil & filter change',
          description: 'Check the cylinder',
          kind: 'expiry',
          hoursInterval: undefined,
          monthsInterval: undefined,
          currentExpiryDate: new Date('2027-06-30T00:00:00Z'),
        },
      },
    }])
  })

  it('saves the reading once per equipment, before the interventions', async () => {
    const { api, calls } = fakeApi()
    const tasks = [
      task({ missing: ['date_baseline', 'hours_reading'], hoursInterval: 100 }),
      task({ id: 2, missing: ['hours_reading'], hoursInterval: 50 }),
    ]
    const eqs = [equipment({ tracksHours: true })]
    const result = await saveGivenDates(
      form({ lastDone: { 1: '2026-12-01' }, meterNow: { 10: '500' } }), tasks, eqs, 'my-space', api,
    )
    // Both tasks got their reading, and the first its date too: two tasks complete.
    expect(result.filled).toEqual([
      { taskId: 1, code: 'hours_reading' },
      { taskId: 2, code: 'hours_reading' },
      { taskId: 1, code: 'date_baseline' },
    ])
    expect(result.failures).toEqual([])
    expect(completedTasks(tasks, result.filled)).toBe(2)
    expect(calls.map(c => c.name)).toEqual(['updateEquipmentHours', 'createIntervention'])
    expect(calls[0].arg).toEqual({ id: 10, equipmentHoursInput: { hours: 500 } })
  })

  it('saves nothing for a task left empty, and fills only the tasks served', async () => {
    const { api, calls } = fakeApi()
    const tasks = [task({ missing: ['date_baseline'] }), task({ id: 2, missing: ['date_baseline'] })]
    const result = await saveGivenDates(form({ lastDone: { 1: '2026-12-01' } }), tasks, [equipment()], 'my-space', api)
    expect(result).toEqual({ filled: [{ taskId: 1, code: 'date_baseline' }], failures: [] })
    expect(calls).toHaveLength(1)
  })

  it('keeps the reason of a refused task beside it, and saves the others', async () => {
    const { api } = fakeApi(call => (call.name === 'createIntervention' && (call.arg as { interventionInput: InterventionInput }).interventionInput.taskId === 2
      ? backendError('Hours cannot be negative')
      : null))
    const tasks = [task({ missing: ['date_baseline'] }), task({ id: 2, missing: ['date_baseline'] })]
    const result = await saveGivenDates(
      form({ lastDone: { 1: '2026-12-01', 2: '2026-12-02' } }), tasks, [equipment()], 'my-space', api,
    )
    expect(result).toEqual({
      filled: [{ taskId: 1, code: 'date_baseline' }],
      failures: [{ kind: 'task', taskId: 2, reason: 'Hours cannot be negative' }],
    })
  })

  it('says no answer came beside each value whose save may have gone through, and where to check (#342)', async () => {
    const { api } = fakeApi(() => new Error('network'))
    const tasks = [
      task({ missing: ['date_baseline', 'hours_reading'], hoursInterval: 100 }),
      task({ id: 2, kind: 'expiry', monthsInterval: undefined, missing: ['expiry_date'] }),
    ]
    const eqs = [equipment({ tracksHours: true })]
    const result = await saveGivenDates(
      form({ lastDone: { 1: '2026-12-01' }, expiryDate: { 2: '2027-06-30' }, meterNow: { 10: '500' } }), tasks, eqs, 'my-space', api,
    )
    expect(result).toEqual({
      filled: [],
      failures: [
        { kind: 'equipment', equipmentId: 10, reason: 'No answer from the server. Check the hour meter before saving again.' },
        { kind: 'task', taskId: 1, reason: 'No answer from the server. Check the history before saving again.' },
        { kind: 'task', taskId: 2, reason: 'No answer from the server. Check the task before saving again.' },
      ],
    })
  })

  it('keeps the reason of a refused reading beside its equipment', async () => {
    const { api } = fakeApi(call => (call.name === 'updateEquipmentHours' ? backendError('Hours cannot be negative') : null))
    const tasks = [task({ missing: ['hours_reading'], hoursInterval: 100 })]
    const eqs = [equipment({ tracksHours: true })]
    const result = await saveGivenDates(form({ meterNow: { 10: '-5' } }), tasks, eqs, 'my-space', api)
    expect(result).toEqual({
      filled: [],
      failures: [{ kind: 'equipment', equipmentId: 10, reason: 'Hours cannot be negative' }],
    })
  })
})

describe('how many tasks became complete', () => {
  it('counts a task only when every value it lacks is filled', () => {
    const tasks = [task({ missing: ['date_baseline', 'hours_reading'] }), task({ id: 2, missing: ['hours_reading'] })]
    expect(completedTasks(tasks, [{ taskId: 1, code: 'hours_reading' }])).toBe(0)
    expect(completedTasks(tasks, [
      { taskId: 1, code: 'hours_reading' },
      { taskId: 2, code: 'hours_reading' },
    ])).toBe(1)
    expect(completedTasks(tasks, [
      { taskId: 1, code: 'hours_reading' },
      { taskId: 1, code: 'date_baseline' },
      { taskId: 2, code: 'hours_reading' },
    ])).toBe(2)
  })

  it('counts a task once, however many saves filled its values', () => {
    const tasks = [task({ missing: ['hours_reading'] })]
    expect(completedTasks(tasks, [
      { taskId: 1, code: 'hours_reading' },
      { taskId: 1, code: 'hours_reading' },
    ])).toBe(1)
  })
})

describe('the message after a save', () => {
  it('says Saved. when the values given left every task incomplete', () => {
    expect(giveDatesMessage(0)).toBe('Saved.')
  })

  it('says how many tasks became complete, in the singular and the plural', () => {
    expect(giveDatesMessage(1)).toBe('1 date saved. The app can now tell when it is due.')
    expect(giveDatesMessage(2)).toBe('2 dates saved. The app can now tell when they are due.')
  })
})
