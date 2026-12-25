import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import type { InterventionBatchResult } from '@generated/api/models/InterventionBatchResult'
import type { InterventionInput } from '@generated/api/models/InterventionInput'
import type { CalendarDate } from '@/lib/calendar-date'
import type { EquipmentRow, TaskRow } from '@/lib/rows'
import { initialDetailsValues } from '@/lib/logWorkStep2'
import type { LogWorkDetailsValues, LogWorkJob } from '@/lib/logWorkStep2'
import {
  batchInputOf, doneDestination, photoFailureText, resultTitle, saveBatch, sendPhotos,
} from '@/lib/logWorkSave'
import type { LogWorkBatchApi, LogWorkPhotoApi, PendingPhoto } from '@/lib/logWorkSave'

// The rules of Log work's save (doc/gui/interventions.md, "Saving";
// doc/data-model.md, "Logging several jobs"): the batch's jobs built from
// step 2's values, a refusal with the refused job's place, the photos sent
// once each and copied to the other jobs, with Try again, and the words of
// the result. Pages only render them.

function task(fields: Partial<TaskRow> & { id: number, name: string }): TaskRow {
  return { equipmentId: 10, kind: 'interval', ...fields } as TaskRow
}

function equipment(fields: Partial<EquipmentRow> & { id: number, name: string }): EquipmentRow {
  return { tracksHours: false, hours: null, ...fields } as EquipmentRow
}

const engine = equipment({ id: 10, name: 'Main Engine', tracksHours: true, hours: 512 })
const winch = equipment({ id: 11, name: 'Port Winch' })
const tender = equipment({ id: 12, name: 'Tender', tracksHours: true, hours: null })

const NOW: CalendarDate = '2026-06-24'

function values(fields: Partial<LogWorkDetailsValues> = {}): LogWorkDetailsValues {
  return { ...initialDetailsValues(NOW), ...fields }
}

function jobTask(id: number, fields: Partial<TaskRow> = {}): LogWorkJob {
  return { kind: 'task', task: task({ id, name: `Task ${id}`, ...fields }) }
}

const oneOff: LogWorkJob = { kind: 'one-off', label: 'Fixed the bilge pump', equipmentId: 11 }

describe('batchInputOf: the batch\'s jobs built from step 2\'s values', () => {
  it('builds one input per job, in the jobs\' order, each with the date', () => {
    const inputs = batchInputOf([jobTask(1), jobTask(2), oneOff], values(), [engine, winch])
    expect(inputs).toHaveLength(3)
    expect(inputs.map(i => i.taskId ?? i.exceptionalLabel)).toEqual([1, 2, 'Fixed the bilge pump'])
    for (const input of inputs) expect(input.date.toISOString()).toBe('2026-06-24T00:00:00.000Z')
  })

  it('names a task job by its task, and a one-off repair by its equipment and label', () => {
    const [taskInput, oneOffInput] = batchInputOf([jobTask(1), oneOff], values(), [engine, winch])
    expect(taskInput.taskId).toBe(1)
    expect(taskInput.equipmentId).toBeUndefined()
    expect(taskInput.exceptionalLabel).toBeUndefined()
    expect(oneOffInput.taskId).toBeUndefined()
    expect(oneOffInput.equipmentId).toBe(11)
    expect(oneOffInput.exceptionalLabel).toBe('Fixed the bilge pump')
  })

  it('sends the reading entered for the job\'s equipment, the prefilled one untouched, and none for a cleared field or an equipment without hours', () => {
    const jobs = [jobTask(1, { equipmentId: 10 }), jobTask(2, { equipmentId: 12 }), jobTask(3, { equipmentId: 11 }), oneOff]
    // Engine: entered 600. Tender: prefilled, but it has no reading. Winch: no hours. One-off on the winch: none either.
    const inputs = batchInputOf(jobs, values({ hours: { 10: 600, 12: null } }), [engine, winch, tender])
    expect(inputs[0].hoursAt).toBe(600)
    expect(inputs[1].hoursAt).toBeUndefined()
    expect(inputs[2].hoursAt).toBeUndefined()
    expect(inputs[3].hoursAt).toBeUndefined()

    // Untouched, the prefilled current reading goes with the job.
    const untouched = batchInputOf([jobTask(1, { equipmentId: 10 })], values(), [engine, winch, tender])
    expect(untouched[0].hoursAt).toBe(512)
  })

  it('sends the new expiry date on an expiry task only', () => {
    const expiry = jobTask(5, { kind: 'expiry' })
    const plain = jobTask(6)
    const inputs = batchInputOf([expiry, plain], values({ expiryDates: { 5: '2027-01-31', 6: '2027-02-01' } }), [engine, winch])
    expect(inputs[0].expiryDate?.toISOString()).toBe('2027-01-31T00:00:00.000Z')
    expect(inputs[1].expiryDate).toBeUndefined()
  })

  it('gives each job its own comment followed by the common one, on a new line', () => {
    const jobs = [jobTask(1), jobTask(2)]
    const form = values({ jobComments: { 'task-1': 'Own note' }, comment: 'Common note' })
    const inputs = batchInputOf(jobs, form, [engine, winch])
    expect(inputs[0].comments).toBe('Own note\nCommon note')
    expect(inputs[1].comments).toBe('Common note')

    expect(batchInputOf(jobs, values({ jobComments: { 'task-1': 'Own note' } }), [engine, winch])[0].comments).toBe('Own note')
    expect(batchInputOf(jobs, values(), [engine, winch])[0].comments).toBeUndefined()
  })

  it('sends the place and the name, trimmed, and omits them when empty', () => {
    const inputs = batchInputOf([jobTask(1)], values({ place: '  Marina X  ', doneBy: 'Self' }), [engine, winch])
    expect(inputs[0].location).toBe('Marina X')
    expect(inputs[0].performedBy).toBe('Self')
    const empty = batchInputOf([jobTask(1)], values({ place: '   ', doneBy: '' }), [engine, winch])
    expect(empty[0].location).toBeUndefined()
    expect(empty[0].performedBy).toBeUndefined()
  })
})

describe('saveBatch: the batch, all or nothing', () => {
  const input: InterventionInput = { taskId: 1, date: new Date('2026-06-24T00:00:00Z') }

  function apiReturning(result: InterventionBatchResult): LogWorkBatchApi {
    return { createInterventionBatch: async () => result }
  }

  it('resolves to the batch\'s answer when the jobs are saved', async () => {
    const result = { interventions: [{ id: 41 }, { id: 42 }], undo: { interventions: [], equipments: [], tasks: [] } } as InterventionBatchResult
    const saved = await saveBatch('my-space', [input], apiReturning(result))
    expect(saved).toEqual({ kind: 'saved', result })
  })

  it('resolves to the refusal with the refused job\'s place when one job is refused', async () => {
    const api: LogWorkBatchApi = {
      createInterventionBatch: async () => {
        throw new ResponseError(new Response(JSON.stringify({ error: 'Hours cannot be negative', index: 1 }), { status: 400 }))
      },
    }
    expect(await saveBatch('my-space', [input, input], api)).toEqual({ kind: 'refused', index: 1, reason: 'Hours cannot be negative' })
  })

  it('resolves to a refusal without a place when the list itself is refused', async () => {
    const listRefused: LogWorkBatchApi = {
      createInterventionBatch: async () => {
        throw new ResponseError(new Response(JSON.stringify({ error: 'interventions must list 1 to 50 jobs' }), { status: 400 }))
      },
    }
    expect(await saveBatch('my-space', [input], listRefused)).toEqual({ kind: 'refused', index: null, reason: 'interventions must list 1 to 50 jobs' })
  })

  it('says no answer came when the server does not answer, so a second Save is not made blindly', async () => {
    const unreachable: LogWorkBatchApi = {
      createInterventionBatch: async () => { throw new Error('network down') },
    }
    expect(await saveBatch('my-space', [input], unreachable)).toEqual({
      kind: 'refused', index: null, reason: 'No answer from the server. Check the history before saving again.',
    })
  })

  it.each([502, 503, 504])('says no answer came when a proxy answers %i with a page of its own (#342)', async status => {
    const proxied: LogWorkBatchApi = {
      createInterventionBatch: async () => { throw new ResponseError(new Response('<html>Gateway</html>', { status })) },
    }
    expect(await saveBatch('my-space', [input], proxied)).toEqual({
      kind: 'refused', index: null, reason: 'No answer from the server. Check the history before saving again.',
    })
  })

  it('keeps the reason the API gives with a 503: it was refused (#342)', async () => {
    const busy: LogWorkBatchApi = {
      createInterventionBatch: async () => { throw new ResponseError(new Response(JSON.stringify({ error: 'the server is busy' }), { status: 503 })) },
    }
    expect(await saveBatch('my-space', [input], busy)).toEqual({ kind: 'refused', index: null, reason: 'the server is busy' })
  })

  it('keeps the fallback reason when an answer arrives without one', async () => {
    const answered: LogWorkBatchApi = {
      createInterventionBatch: async () => {
        throw new ResponseError(new Response('oops', { status: 500 }))
      },
    }
    expect(await saveBatch('my-space', [input], answered)).toEqual({ kind: 'refused', index: null, reason: 'Failed to save the jobs' })
  })
})

describe('sendPhotos: each photo once, copied to the other jobs', () => {
  const file = (name: string) => new Blob([name], { type: 'image/png' })

  interface Call { kind: 'upload' | 'copy', id: number, name?: string, targets?: number[] }

  function recordingApi(fail: (call: Call, count: number) => boolean) {
    const calls: Call[] = []
    let uploads = 0
    const api: LogWorkPhotoApi = {
      uploadInterventionFile: async req => {
        const call: Call = { kind: 'upload', id: req.id }
        calls.push(call)
        if (fail(call, calls.length)) throw new Error('refused')
        uploads += 1
        return { name: `stored-${uploads}.png` }
      },
      copyInterventionFile: async req => {
        const call: Call = { kind: 'copy', id: req.id, name: req.filename, targets: req.interventionFileCopyInput.interventionIds }
        calls.push(call)
        if (fail(call, calls.length)) throw new Error('refused')
        return []
      },
    }
    return { api, calls }
  }

  it('uploads each photo to the first job and copies it to the others', async () => {
    const { api, calls } = recordingApi(() => false)
    const failed = await sendPhotos([{ file: file('a.png') }, { file: file('b.png') }], [41, 42, 43], api)
    expect(failed).toEqual([])
    expect(calls).toEqual([
      { kind: 'upload', id: 41 },
      { kind: 'copy', id: 41, name: 'stored-1.png', targets: [42, 43] },
      { kind: 'upload', id: 41 },
      { kind: 'copy', id: 41, name: 'stored-2.png', targets: [42, 43] },
    ])
  })

  it('uploads only, with a single job', async () => {
    const { api, calls } = recordingApi(() => false)
    expect(await sendPhotos([{ file: file('a.png') }], [41], api)).toEqual([])
    expect(calls).toEqual([{ kind: 'upload', id: 41 }])
  })

  it('collects a failed photo and still sends the others', async () => {
    const { api, calls } = recordingApi(call => call.kind === 'upload' && calls.length === 1)
    const photos: PendingPhoto[] = [{ file: file('a.png') }, { file: file('b.png') }]
    const failed = await sendPhotos(photos, [41, 42], api)
    expect(failed).toHaveLength(1)
    expect(failed[0].file).toBe(photos[0].file)
    expect(failed[0].uploadedName).toBeUndefined()
    expect(calls.map(c => c.kind)).toEqual(['upload', 'upload', 'copy'])
  })

  it('keeps the stored name of a photo whose copy failed, so Try again copies without uploading again', async () => {
    const { api, calls } = recordingApi(call => call.kind === 'copy')
    const failed = await sendPhotos([{ file: file('a.png') }], [41, 42], api)
    expect(failed).toHaveLength(1)
    expect(failed[0].uploadedName).toBe('stored-1.png')

    // Try again: the copy alone, no second upload.
    calls.length = 0
    const retried = recordingApi(() => false)
    expect(await sendPhotos(failed, [41, 42], retried.api)).toEqual([])
    expect(retried.calls).toEqual([{ kind: 'copy', id: 41, name: 'stored-1.png', targets: [42] }])
  })

  it('uploads again on Try again when the upload itself failed', async () => {
    const first = recordingApi(() => true)
    const failed = await sendPhotos([{ file: file('a.png') }], [41, 42], first.api)
    expect(failed).toHaveLength(1)
    expect(failed[0].uploadedName).toBeUndefined()

    const retry = recordingApi(() => false)
    expect(await sendPhotos(failed, [41, 42], retry.api)).toEqual([])
    expect(retry.calls.map(c => c.kind)).toEqual(['upload', 'copy'])
  })
})

describe('the words of the save', () => {
  it('says how many photos could not be added', () => {
    expect(photoFailureText(1)).toBe('1 photo could not be added')
    expect(photoFailureText(2)).toBe('2 photos could not be added')
  })

  it('titles the result with the count of jobs logged', () => {
    expect(resultTitle(1)).toBe('1 job logged')
    expect(resultTitle(3)).toBe('3 jobs logged')
  })

  it('returns Done to the page Log work was opened from, or to Home', () => {
    const origin = 'https://app.example'
    // Opened from a card of Home — the referrer is Home —: Home, not the
    // task page the card's ?task= names.
    expect(doneDestination('my-space', { taskId: 12, equipmentId: null }, origin + '/s/my-space/', origin)).toBe('/s/my-space/')
    // Opened from a task page: the task page.
    expect(doneDestination('my-space', { taskId: 12, equipmentId: null }, origin + '/s/my-space/tasks/12', origin)).toBe('/s/my-space/tasks/12')
    // No referrer names the opener: the task page the address names.
    expect(doneDestination('my-space', { taskId: 12, equipmentId: null }, '', origin)).toBe('/s/my-space/tasks/12')
    expect(doneDestination('my-space', { taskId: 12, equipmentId: null }, 'https://other.example/s/my-space/', origin)).toBe('/s/my-space/tasks/12')
    // Opened from an equipment page: the equipment page.
    expect(doneDestination('my-space', { taskId: null, equipmentId: 4 }, origin + '/s/my-space/equipments/4', origin)).toBe('/s/my-space/equipments/4')
    // Opened from the navigation's plain address: Home.
    expect(doneDestination('my-space', { taskId: null, equipmentId: null }, origin + '/s/my-space/history', origin)).toBe('/s/my-space/')
    expect(doneDestination('my-space', { taskId: null, equipmentId: null }, '', origin)).toBe('/s/my-space/')
  })
})
