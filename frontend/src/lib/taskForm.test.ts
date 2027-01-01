import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { ResponseError } from '@generated/api/runtime'
import { messages as en } from '@/locales/en/messages'
import { apiToday } from '@/lib/calendar-date'
import {
  asksCurrentExpiryDate, canSaveTask, deleteTask, howOftenText, intervalError, intervalOf, kindFields, newTaskForm, saveTask, TaskDeleter,
  TaskFormValues, taskFormOf, taskFormTitle, taskKindText, TaskSaver, toTaskInput,
} from '@/lib/taskForm'

const oilChange: TaskFormValues = {
  name: 'Oil change', description: '', kind: 'interval', hoursInterval: '100', monthsInterval: '12', currentExpiryDate: '',
}
const flare: TaskFormValues = {
  name: 'Replace flare', description: '', kind: 'expiry', hoursInterval: '', monthsInterval: '', currentExpiryDate: '2029-03-31',
}

describe('newTaskForm', () => {
  it('opens Add task empty, as an interval task', () => {
    expect(newTaskForm()).toEqual({
      name: '', description: '', kind: 'interval', hoursInterval: '', monthsInterval: '', currentExpiryDate: '',
    })
  })
})

describe('taskFormOf', () => {
  it("opens Edit task with an interval task's values", () => {
    expect(taskFormOf({ id: 1, equipmentId: 1, name: 'Oil change', description: 'Engine oil', kind: 'interval', hoursInterval: 100, monthsInterval: 12 }))
      .toEqual({ name: 'Oil change', description: 'Engine oil', kind: 'interval', hoursInterval: '100', monthsInterval: '12', currentExpiryDate: '' })
  })

  it("opens Edit task with an expiry task's current expiry date", () => {
    expect(taskFormOf({ id: 2, equipmentId: 1, name: 'Replace flare', kind: 'expiry', currentExpiryDate: '2029-03-31' }))
      .toEqual({ name: 'Replace flare', description: '', kind: 'expiry', hoursInterval: '', monthsInterval: '', currentExpiryDate: '2029-03-31' })
  })

  it('reads a task with no kind as an interval task, and a missing interval as none', () => {
    expect(taskFormOf({ id: 3, equipmentId: 1, name: 'Grease' })).toMatchObject({ kind: 'interval', hoursInterval: '', monthsInterval: '' })
  })

  it('reads a stored interval of 0 as none', () => {
    expect(taskFormOf({ id: 4, equipmentId: 1, name: 'Grease', hoursInterval: 0, monthsInterval: 6 })).toMatchObject({ hoursInterval: '', monthsInterval: '6' })
  })

  it('opens a stored negative interval as it is, so intervalError refuses it (#195)', () => {
    expect(taskFormOf({ id: 5, equipmentId: 1, name: 'Grease', monthsInterval: -3 })).toMatchObject({ monthsInterval: '-3' })
  })
})

describe('intervalError', () => {
  it.each(['', '1', '100', '05', '9007199254740991'])('accepts %j: none, or a whole number of 1 or more', text => {
    expect(intervalError(text)).toBeNull()
  })

  // #195: the field keeps the text typed, and anything but a whole number of 1
  // or more is refused, never rounded nor dropped.
  it.each(['0', '00', '-3', '-05', '1.5', '0.5', '1.05', '3.0', '1e3', '-0'])('refuses %j: an interval is a whole number of 1 or more', text => {
    expect(intervalError(text)).toBe('A whole number, 1 or more.')
  })

  it.each(['9007199254740992', '99999999999999999999999'])('refuses %j: beyond a safe integer, it would not be saved as typed', text => {
    expect(intervalError(text)).toBe('A whole number, 1 or more.')
  })
})

describe('intervalOf', () => {
  it.each<[string, number | undefined]>([
    ['100', 100],
    ['05', 5],
    ['', undefined],
  ])('%j saves %j', (text, expected) => {
    expect(intervalOf(text)).toBe(expected)
  })
})

describe('canSaveTask', () => {
  it.each<[string, TaskFormValues, boolean]>([
    ['an interval task with both intervals', oilChange, true],
    ['an interval task with an hours interval only', { ...oilChange, monthsInterval: '' }, true],
    ['an interval task with a months interval only', { ...oilChange, hoursInterval: '' }, true],
    ['an interval task with no interval', { ...oilChange, hoursInterval: '', monthsInterval: '' }, false],
    ['an interval task whose intervals are negative', { ...oilChange, hoursInterval: '-1', monthsInterval: '-1' }, false],
    // #195: a refused interval blocks the save, even beside a valid one; it is never dropped nor rounded.
    ['an interval task with a decimal months interval', { ...oilChange, hoursInterval: '', monthsInterval: '1.5' }, false],
    ['an interval task with a decimal hours interval', { ...oilChange, hoursInterval: '1.5' }, false],
    ['an interval task with a negative months interval beside a valid hours interval', { ...oilChange, hoursInterval: '7', monthsInterval: '-3' }, false],
    ['an interval task with a months interval of 0 beside a valid hours interval', { ...oilChange, monthsInterval: '0' }, false],
    ['an expiry task, whatever its hidden intervals hold', { ...flare, hoursInterval: '-3', monthsInterval: '1.5' }, true],
    ['without a name', { ...oilChange, name: '' }, false],
    ['with a blank name', { ...oilChange, name: '   ' }, false],
    ['an expiry task with a current expiry date', flare, true],
    ['an expiry task without a current expiry date: it is optional', { ...flare, currentExpiryDate: '' }, true],
    ['an expiry task without a name', { ...flare, name: ' ' }, false],
    ['a new task before anything is entered', newTaskForm(), false],
  ])('%s', (_name, form, expected) => {
    expect(canSaveTask(form, true)).toBe(expected)
  })

  // #181: on an equipment that does not track hours, the form hides the hours
  // interval a task kept from when it did. Only the fields shown count.
  it.each<[string, TaskFormValues, boolean]>([
    ['a hidden hours interval is not the one interval the task needs', { ...oilChange, monthsInterval: '' }, false],
    ['a months interval beside a hidden hours interval', oilChange, true],
    ['a hidden hours interval that is not an interval does not block the save', { ...oilChange, hoursInterval: '-3', monthsInterval: '6' }, true],
    ['a months interval that is not an interval still blocks it', { ...oilChange, monthsInterval: '-3' }, false],
  ])('on an equipment that does not track hours: %s', (_name, form, expected) => {
    expect(canSaveTask(form, false)).toBe(expected)
  })
})

describe('kindFields', () => {
  it('an interval task sends the intervals entered', () => {
    expect(kindFields(oilChange, true)).toEqual({ hoursInterval: 100, monthsInterval: 12 })
  })

  it('an interval task sends no interval for none', () => {
    expect(kindFields({ ...oilChange, hoursInterval: '', monthsInterval: '6' }, true)).toEqual({ hoursInterval: undefined, monthsInterval: 6 })
  })

  it('an interval task never sends a current expiry date', () => {
    expect(kindFields({ ...oilChange, currentExpiryDate: '2029-03-31' }, true)).not.toHaveProperty('currentExpiryDate')
  })

  it('an expiry task sends its current expiry date as UTC midnight of the day, and no interval', () => {
    expect(kindFields({ ...flare, hoursInterval: '100', monthsInterval: '12' }, true)).toEqual({
      hoursInterval: undefined, monthsInterval: undefined, currentExpiryDate: new Date(Date.UTC(2029, 2, 31)),
    })
  })

  it('an expiry task without a current expiry date sends none', () => {
    expect(kindFields({ ...flare, currentExpiryDate: '' }, true)).toEqual({ hoursInterval: undefined, monthsInterval: undefined, currentExpiryDate: undefined })
  })

  it('never sends the hours interval the form hides, on an equipment that does not track hours: the backend keeps it (#181)', () => {
    expect(kindFields(oilChange, false)).toEqual({ hoursInterval: undefined, monthsInterval: 12 })
    expect(kindFields({ ...oilChange, hoursInterval: '-3', monthsInterval: '6' }, false)).toEqual({ hoursInterval: undefined, monthsInterval: 6 })
  })
})

describe('toTaskInput', () => {
  it('sends the equipment, the trimmed name and description, the kind and its fields', () => {
    expect(toTaskInput({ ...oilChange, name: ' Oil change ', description: ' Engine oil ' }, 7, true)).toEqual({
      equipmentId: 7, name: 'Oil change', description: 'Engine oil', kind: 'interval', hoursInterval: 100, monthsInterval: 12,
    })
  })

  it('sends no description when it is blank', () => {
    expect(toTaskInput({ ...oilChange, description: '  ' }, 7, true).description).toBeUndefined()
  })

  it('an expiry task sends its kind and current expiry date', () => {
    expect(toTaskInput(flare, 7, true)).toEqual({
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
        return { id: 42 }
      },
      updateTask: async (req) => {
        updated.push(req)
        if (fail) throw fail
      },
    }
    return { api, created, updated }
  }

  it('creates the task without a taskId, and resolves to the id of the task created, whose page opens', async () => {
    const { api, created, updated } = fakeApi()

    expect(await saveTask(oilChange, { equipmentId: 7, taskId: null, tracksHours: true }, 'our-boat', api)).toEqual({ failure: null, newTaskId: 42 })
    expect(created).toEqual([{ slug: 'our-boat', today: apiToday(), taskInput: toTaskInput(oilChange, 7, true) }])
    expect(updated).toEqual([])
  })

  it('updates the task with a taskId, and resolves to no new task: an edit stays on its page', async () => {
    const { api, created, updated } = fakeApi()

    expect(await saveTask(flare, { equipmentId: 7, taskId: 12, tracksHours: true }, 'our-boat', api)).toEqual({ failure: null, newTaskId: null })
    expect(updated).toEqual([{ id: 12, today: apiToday(), taskInput: toTaskInput(flare, 7, true) }])
    expect(created).toEqual([])
  })

  it('saves an edit with the hours interval hidden as the months interval only, on an equipment that does not track hours (#181)', async () => {
    const { api, updated } = fakeApi()
    const kept = { ...oilChange, hoursInterval: '-3', monthsInterval: '6' }

    expect(await saveTask(kept, { equipmentId: 7, taskId: 12, tracksHours: false }, 'our-boat', api)).toEqual({ failure: null, newTaskId: null })
    expect(updated).toEqual([{ id: 12, today: apiToday(), taskInput: { equipmentId: 7, name: 'Oil change', description: undefined, kind: 'interval', hoursInterval: undefined, monthsInterval: 6 } }])
  })

  it('resolves to a fixed message on failure, never the backend reason', async () => {
    const reason = new ResponseError(new Response(JSON.stringify({ error: 'hours_interval requires the equipment to have hour-meter tracking enabled' }), { status: 400 }))

    expect(await saveTask(oilChange, { equipmentId: 7, taskId: null, tracksHours: true }, 'our-boat', fakeApi(reason).api)).toEqual({ failure: 'Failed to add task', newTaskId: null })
    expect(await saveTask(oilChange, { equipmentId: 7, taskId: 12, tracksHours: true }, 'our-boat', fakeApi(reason).api)).toEqual({ failure: 'Failed to update task', newTaskId: null })
  })

  it('says no answer came when the save may have gone through, and where to check (#342)', async () => {
    const dropped = fakeApi(new Error('network')).api
    const proxied = () => fakeApi(new ResponseError(new Response('<html>Gateway</html>', { status: 504 }))).api
    const added = { failure: 'No answer from the server. Check the maintenance program before saving again.', newTaskId: null }
    const edited = { failure: 'No answer from the server. Check the task before saving again.', newTaskId: null }

    expect(await saveTask(oilChange, { equipmentId: 7, taskId: null, tracksHours: true }, 'our-boat', dropped)).toEqual(added)
    expect(await saveTask(oilChange, { equipmentId: 7, taskId: null, tracksHours: true }, 'our-boat', proxied())).toEqual(added)
    expect(await saveTask(oilChange, { equipmentId: 7, taskId: 12, tracksHours: true }, 'our-boat', dropped)).toEqual(edited)
  })
})

describe('taskFormTitle', () => {
  it('titles a new task "New task in the program", and an edit "Edit task" (doc/gui/tasks.md, "Task form")', () => {
    expect(taskFormTitle(true)).toBe('New task in the program')
    expect(taskFormTitle(false)).toBe('Edit task')
  })
})

describe('howOftenText', () => {
  it('asks how often the manufacturer asks for it', () => {
    expect(howOftenText(false)).toBe('How often the manufacturer asks for it.')
  })

  it('adds that the first one reached counts when both fields show, on an equipment that tracks hours', () => {
    expect(howOftenText(true)).toBe('How often the manufacturer asks for it. If you give both, the first one reached counts.')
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

describe('the task form texts resolve when called, so a language change changes them', () => {
  const FR = {
    'A whole number, 1 or more.': 'Un nombre entier, 1 ou plus.',
    'New task in the program': 'Nouvelle tâche dans le programme',
    'Edit task': 'Modifier la tâche',
    'How often the manufacturer asks for it.': 'À quelle fréquence le fabricant le demande.',
    'How often the manufacturer asks for it. If you give both, the first one reached counts.':
      'À quelle fréquence le fabricant le demande. Si vous indiquez les deux, la première échéance atteinte compte.',
    'Interval task': 'Tâche périodique',
    'Expiry task': 'Tâche à échéance',
    'No answer from the server. Check the maintenance program before saving again.':
      'Pas de réponse du serveur. Vérifiez le programme de maintenance avant de réenregistrer.',
    'No answer from the server. Check the task before saving again.':
      'Pas de réponse du serveur. Vérifiez la tâche avant de réenregistrer.',
    'Failed to add task': 'Échec de l’ajout de la tâche',
    'Failed to update task': 'Échec de la mise à jour de la tâche',
    'Failed to delete task': 'Échec de la suppression de la tâche',
  }

  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: FR })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('resolves the interval error in the language in use', () => {
    expect(intervalError('1.5')).toBe('Un nombre entier, 1 ou plus.')
    expect(intervalError('6')).toBeNull()
  })

  it('resolves the titles, the how-often text and the kind text in the language in use', () => {
    expect(taskFormTitle(true)).toBe('Nouvelle tâche dans le programme')
    expect(taskFormTitle(false)).toBe('Modifier la tâche')
    expect(howOftenText(false)).toBe('À quelle fréquence le fabricant le demande.')
    expect(howOftenText(true)).toBe('À quelle fréquence le fabricant le demande. Si vous indiquez les deux, la première échéance atteinte compte.')
    expect(taskKindText('interval')).toBe('Tâche périodique')
    expect(taskKindText('expiry')).toBe('Tâche à échéance')
  })

  it('resolves the save failures in the language in use', async () => {
    const dropped: TaskSaver = {
      createTask: async () => { throw new Error('network') },
      updateTask: async () => { throw new Error('network') },
    }
    const refused: TaskSaver = {
      createTask: async () => { throw new ResponseError(new Response(JSON.stringify({ error: 'no' }), { status: 400 })) },
      updateTask: async () => { throw new ResponseError(new Response(JSON.stringify({ error: 'no' }), { status: 400 })) },
    }

    expect(await saveTask(oilChange, { equipmentId: 7, taskId: null, tracksHours: true }, 'our-boat', dropped))
      .toEqual({ failure: 'Pas de réponse du serveur. Vérifiez le programme de maintenance avant de réenregistrer.', newTaskId: null })
    expect(await saveTask(oilChange, { equipmentId: 7, taskId: 12, tracksHours: true }, 'our-boat', dropped))
      .toEqual({ failure: 'Pas de réponse du serveur. Vérifiez la tâche avant de réenregistrer.', newTaskId: null })
    expect(await saveTask(oilChange, { equipmentId: 7, taskId: null, tracksHours: true }, 'our-boat', refused))
      .toEqual({ failure: 'Échec de l’ajout de la tâche', newTaskId: null })
    expect(await saveTask(oilChange, { equipmentId: 7, taskId: 12, tracksHours: true }, 'our-boat', refused))
      .toEqual({ failure: 'Échec de la mise à jour de la tâche', newTaskId: null })
  })

  it('resolves the delete failure in the language in use', async () => {
    const api: TaskDeleter = { deleteTask: async () => { throw new Error('network') } }

    expect(await deleteTask(12, api)).toBe('Échec de la suppression de la tâche')
  })
})
