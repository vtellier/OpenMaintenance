import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import {
  asksCurrentExpiryDate, canSaveTask, deleteTask, intervalError, intervalFromInput, intervalValue, kindFields, newTaskForm, saveTask, TaskDeleter,
  TaskFormValues, taskFormOf, taskKindText, TaskSaver, toTaskInput,
} from '@/lib/taskForm'

const oilChange: TaskFormValues = {
  name: 'Oil change', description: '', kind: 'interval', hoursInterval: 100, monthsInterval: 12, currentExpiryDate: '',
}
const flare: TaskFormValues = {
  name: 'Replace flare', description: '', kind: 'expiry', hoursInterval: null, monthsInterval: null, currentExpiryDate: '2029-03-31',
}

describe('newTaskForm', () => {
  it('opens Add task empty, as an interval task', () => {
    expect(newTaskForm()).toEqual({
      name: '', description: '', kind: 'interval', hoursInterval: null, monthsInterval: null, currentExpiryDate: '',
    })
  })
})

describe('taskFormOf', () => {
  it("opens Edit task with an interval task's values", () => {
    expect(taskFormOf({ id: 1, equipmentId: 1, name: 'Oil change', description: 'Engine oil', kind: 'interval', hoursInterval: 100, monthsInterval: 12 }))
      .toEqual({ name: 'Oil change', description: 'Engine oil', kind: 'interval', hoursInterval: 100, monthsInterval: 12, currentExpiryDate: '' })
  })

  it("opens Edit task with an expiry task's current expiry date", () => {
    expect(taskFormOf({ id: 2, equipmentId: 1, name: 'Replace flare', kind: 'expiry', currentExpiryDate: '2029-03-31' }))
      .toEqual({ name: 'Replace flare', description: '', kind: 'expiry', hoursInterval: null, monthsInterval: null, currentExpiryDate: '2029-03-31' })
  })

  it('reads a task with no kind as an interval task, and a missing interval as none', () => {
    expect(taskFormOf({ id: 3, equipmentId: 1, name: 'Grease' })).toMatchObject({ kind: 'interval', hoursInterval: null, monthsInterval: null })
  })

  it('reads a stored interval of 0 as none', () => {
    expect(taskFormOf({ id: 4, equipmentId: 1, name: 'Grease', hoursInterval: 0, monthsInterval: 6 })).toMatchObject({ hoursInterval: null, monthsInterval: 6 })
  })
})

describe('intervalFromInput', () => {
  // The number typed, never rounded nor dropped: intervalError refuses what is
  // not an interval (#195).
  it.each<[string, number | null]>([
    ['100', 100],
    ['05', 5],
    ['', null],
    ['0', 0],
    ['12.7', 12.7],
    ['-5', -5],
  ])('%j reads as %j', (raw, expected) => {
    expect(intervalFromInput(raw)).toBe(expected)
  })
})

describe('intervalValue', () => {
  it('shows the interval as typed, and nothing for none', () => {
    expect(intervalValue(100)).toBe('100')
    expect(intervalValue(null)).toBe('')
    expect(intervalValue(0)).toBe('0')
    expect(intervalValue(1.5)).toBe('1.5')
    expect(intervalValue(-5)).toBe('-5')
  })
})

describe('intervalError', () => {
  it('accepts none, and a whole number of 1 or more', () => {
    expect(intervalError(null)).toBeNull()
    expect(intervalError(1)).toBeNull()
    expect(intervalError(100)).toBeNull()
  })

  it.each([0, -3, 1.5, 0.5, Number.NaN])('refuses %d: an interval is a whole number of 1 or more (#195)', interval => {
    expect(intervalError(interval)).toBe('A whole number, 1 or more.')
  })

  it.each([2 ** 53, 1e21])('refuses %d: beyond a safe integer, it would not be saved as typed', interval => {
    expect(intervalError(interval)).toBe('A whole number, 1 or more.')
  })
})

describe('canSaveTask', () => {
  it.each<[string, TaskFormValues, boolean]>([
    ['an interval task with both intervals', oilChange, true],
    ['an interval task with an hours interval only', { ...oilChange, monthsInterval: null }, true],
    ['an interval task with a months interval only', { ...oilChange, hoursInterval: null }, true],
    ['an interval task with no interval', { ...oilChange, hoursInterval: null, monthsInterval: null }, false],
    ['an interval task whose intervals are negative', { ...oilChange, hoursInterval: -1, monthsInterval: -1 }, false],
    // #195: a refused interval blocks the save, even beside a valid one; it is never dropped nor rounded.
    ['an interval task with a decimal months interval', { ...oilChange, hoursInterval: null, monthsInterval: 1.5 }, false],
    ['an interval task with a decimal hours interval', { ...oilChange, hoursInterval: 1.5 }, false],
    ['an interval task with a negative months interval beside a valid hours interval', { ...oilChange, hoursInterval: 7, monthsInterval: -3 }, false],
    ['an interval task with a months interval of 0 beside a valid hours interval', { ...oilChange, monthsInterval: 0 }, false],
    ['an expiry task, whatever its hidden intervals hold', { ...flare, hoursInterval: -3, monthsInterval: 1.5 }, true],
    ['without a name', { ...oilChange, name: '' }, false],
    ['with a blank name', { ...oilChange, name: '   ' }, false],
    ['an expiry task with a current expiry date', flare, true],
    ['an expiry task without a current expiry date: it is optional', { ...flare, currentExpiryDate: '' }, true],
    ['an expiry task without a name', { ...flare, name: ' ' }, false],
    ['a new task before anything is entered', newTaskForm(), false],
  ])('%s', (_name, form, expected) => {
    expect(canSaveTask(form)).toBe(expected)
  })

  it('counts an hours interval the form hides, on an equipment that does not track hours (#181)', () => {
    // Today's behaviour, pinned: the form passes no equipment, so a task that
    // kept its hours interval after the hour-meter was turned off can save
    // with no months interval. #181 records it.
    expect(canSaveTask({ ...oilChange, monthsInterval: null })).toBe(true)
  })
})

describe('kindFields', () => {
  it('an interval task sends the intervals entered', () => {
    expect(kindFields(oilChange)).toEqual({ hoursInterval: 100, monthsInterval: 12 })
  })

  it('an interval task sends no interval for none', () => {
    expect(kindFields({ ...oilChange, hoursInterval: null, monthsInterval: 6 })).toEqual({ hoursInterval: undefined, monthsInterval: 6 })
  })

  it('an interval task never sends a current expiry date', () => {
    expect(kindFields({ ...oilChange, currentExpiryDate: '2029-03-31' })).not.toHaveProperty('currentExpiryDate')
  })

  it('an expiry task sends its current expiry date as UTC midnight of the day, and no interval', () => {
    expect(kindFields({ ...flare, hoursInterval: 100, monthsInterval: 12 })).toEqual({
      hoursInterval: undefined, monthsInterval: undefined, currentExpiryDate: new Date(Date.UTC(2029, 2, 31)),
    })
  })

  it('an expiry task without a current expiry date sends none', () => {
    expect(kindFields({ ...flare, currentExpiryDate: '' })).toEqual({ hoursInterval: undefined, monthsInterval: undefined, currentExpiryDate: undefined })
  })

  it('sends an hours interval the form hides, on an equipment that does not track hours (#181)', () => {
    // Today's behaviour, pinned: the backend rejects it on such an equipment.
    expect(kindFields({ ...oilChange, monthsInterval: null }).hoursInterval).toBe(100)
  })
})

describe('toTaskInput', () => {
  it('sends the equipment, the trimmed name and description, the kind and its fields', () => {
    expect(toTaskInput({ ...oilChange, name: ' Oil change ', description: ' Engine oil ' }, 7)).toEqual({
      equipmentId: 7, name: 'Oil change', description: 'Engine oil', kind: 'interval', hoursInterval: 100, monthsInterval: 12,
    })
  })

  it('sends no description when it is blank', () => {
    expect(toTaskInput({ ...oilChange, description: '  ' }, 7).description).toBeUndefined()
  })

  it('an expiry task sends its kind and current expiry date', () => {
    expect(toTaskInput(flare, 7)).toEqual({
      equipmentId: 7, name: 'Replace flare', description: undefined, kind: 'expiry',
      hoursInterval: undefined, monthsInterval: undefined, currentExpiryDate: new Date(Date.UTC(2029, 2, 31)),
    })
  })
})

describe('saveTask', () => {
  function fakeApi(fail?: Error) {
    const created: Parameters<TaskSaver['createTask']>[0][] = []
    const updated: Parameters<TaskSaver['updateTask']>[0][] = []
    const api: TaskSaver = {
      createTask: async (req) => {
        created.push(req)
        if (fail) throw fail
      },
      updateTask: async (req) => {
        updated.push(req)
        if (fail) throw fail
      },
    }
    return { api, created, updated }
  }

  it('creates the task without a taskId, and resolves to null', async () => {
    const { api, created, updated } = fakeApi()

    expect(await saveTask(oilChange, { equipmentId: 7, taskId: null }, api)).toBeNull()
    expect(created).toEqual([{ taskInput: toTaskInput(oilChange, 7) }])
    expect(updated).toEqual([])
  })

  it('updates the task with a taskId, and resolves to null', async () => {
    const { api, created, updated } = fakeApi()

    expect(await saveTask(flare, { equipmentId: 7, taskId: 12 }, api)).toBeNull()
    expect(updated).toEqual([{ id: 12, taskInput: toTaskInput(flare, 7) }])
    expect(created).toEqual([])
  })

  it('resolves to a fixed message on failure, never the backend reason', async () => {
    const reason = new ResponseError(new Response(JSON.stringify({ error: 'hours_interval requires the equipment to have hour-meter tracking enabled' }), { status: 400 }))

    expect(await saveTask(oilChange, { equipmentId: 7, taskId: null }, fakeApi(reason).api)).toBe('Failed to add task')
    expect(await saveTask(oilChange, { equipmentId: 7, taskId: 12 }, fakeApi(reason).api)).toBe('Failed to update task')
    expect(await saveTask(oilChange, { equipmentId: 7, taskId: 12 }, fakeApi(new Error('network')).api)).toBe('Failed to update task')
  })
})

describe('taskKindText', () => {
  it("names the task's kind, which the edit form shows instead of the choice", () => {
    expect(taskKindText('interval')).toBe('Interval task')
    expect(taskKindText('expiry')).toBe('Expiry task')
  })
})

describe('asksCurrentExpiryDate', () => {
  it('asks for an expiry task with no intervention, as Add task always is', () => {
    expect(asksCurrentExpiryDate(flare, false)).toBe(true)
  })

  it('no longer asks once the task has an intervention: logging a replacement sets the date', () => {
    expect(asksCurrentExpiryDate(flare, true)).toBe(false)
  })

  it('never asks for an interval task', () => {
    expect(asksCurrentExpiryDate(oilChange, false)).toBe(false)
  })
})

describe('deleteTask', () => {
  function fakeApi(failure?: Error) {
    const calls: { id: number }[] = []
    const api: TaskDeleter = {
      async deleteTask(req) {
        calls.push(req)
        if (failure) throw failure
      },
    }
    return { api, calls }
  }

  it('deletes the task by its id, and resolves to null', async () => {
    const { api, calls } = fakeApi()

    expect(await deleteTask(12, api)).toBeNull()
    expect(calls).toEqual([{ id: 12 }])
  })

  it('resolves to "Failed to delete task", whatever the backend says', async () => {
    const refused = new ResponseError(new Response(JSON.stringify({ error: 'task not found' }), { status: 404 }))

    expect(await deleteTask(12, fakeApi(refused).api)).toBe('Failed to delete task')
    expect(await deleteTask(12, fakeApi(new Error('network')).api)).toBe('Failed to delete task')
  })
})
