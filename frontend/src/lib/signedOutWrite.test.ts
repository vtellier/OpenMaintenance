import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import { failureOf } from '@/lib/accountFailure'
import { stopUsingMainPhoto, deleteSourcedPhoto } from '@/lib/equipmentPhoto'
import { deleteDocument } from '@/lib/equipmentDocuments'
import { deleteEquipment } from '@/lib/equipmentForm'
import { extractErrorMessage } from '@/lib/format'
import { deleteIntervention } from '@/lib/interventionForm'
import { saveBatch } from '@/lib/logWorkSave'
import { undoBatch } from '@/lib/logWorkResult'
import { deletePhoto } from '@/lib/photos'
import { deleteTask, newTaskForm, saveTask } from '@/lib/taskForm'
import { checkForUpdates } from '@/lib/updateCheck'
import { writeFailureMessage, writeFailureOf } from '@/lib/writeFailure'

// A 401 to a write keeps the page, so whatever the write was, it says how to
// go on (doc/gui/sign-in.md, "Signed out from elsewhere"; #349).

const SIGNED_OUT = 'You are signed out. Sign in in another tab, then save again.'
const unauthorized = () => new ResponseError(new Response(JSON.stringify({ error: 'sign in required' }), { status: 401 }))
const refuse = async (): Promise<never> => { throw unauthorized() }

describe('a write answered 401', () => {
  it('is the signed-out outcome of the shared rule', async () => {
    expect(await writeFailureOf(unauthorized())).toEqual({ kind: 'signed-out' })
    expect(await writeFailureMessage(unauthorized(), 'Failed to save', 'the history')).toBe(SIGNED_OUT)
  })

  it('says so where the server reason would show', async () => {
    expect(await extractErrorMessage(unauthorized(), 'Failed to save')).toBe(SIGNED_OUT)
    expect((await failureOf(unauthorized(), { fallback: 'Could not save.' })).message).toBe(SIGNED_OUT)
    expect((await failureOf(unauthorized(), { fallback: 'Could not save.', serverReason: false })).message).toBe(SIGNED_OUT)
  })

  it('says so for a batch of jobs and a task', async () => {
    expect(await saveBatch('my-space', [], { createInterventionBatch: refuse })).toEqual({ kind: 'refused', index: null, reason: SIGNED_OUT })
    const form = { ...newTaskForm(), name: 'Oil change', monthsInterval: '6' }
    const api = { createTask: refuse, updateTask: refuse }
    expect((await saveTask(form, { equipmentId: 1, taskId: null, tracksHours: false }, 'my-space', api)).failure).toBe(SIGNED_OUT)
  })

  it('says so for the writes that otherwise have a message of their own', async () => {
    expect(await deleteTask(1, { deleteTask: refuse })).toBe(SIGNED_OUT)
    expect(await deleteEquipment(1, { deleteEquipment: refuse })).toBe(SIGNED_OUT)
    expect(await deleteIntervention({ id: 1 }, { equipments: [], interventions: [], tasks: [] }, { deleteIntervention: refuse })).toEqual({ error: SIGNED_OUT })
    expect(await deleteDocument(1, 'manual.pdf', { deleteEquipmentFile: refuse })).toBe(SIGNED_OUT)
    expect(await stopUsingMainPhoto(1, { deleteEquipmentPhoto: refuse })).toBe(SIGNED_OUT)
    expect(await deletePhoto('a.jpg', { list: async () => [], upload: refuse, remove: refuse })).toBe(SIGNED_OUT)
    expect(await deleteSourcedPhoto(
      { name: 'a.jpg', source: { type: 'equipment', id: 1 } } as Parameters<typeof deleteSourcedPhoto>[0],
      { equipments: { deleteEquipmentPhotoFile: refuse }, tasks: { deleteTaskFile: refuse }, interventions: { deleteInterventionFile: refuse } },
    )).toBe(SIGNED_OUT)
    expect(await undoBatch('my-space', { interventions: [], equipments: [], tasks: [] }, { undoInterventionBatch: refuse })).toBe(SIGNED_OUT)
    expect((await checkForUpdates({ checkForUpdates: refuse })).message).toEqual({ text: SIGNED_OUT, failed: true })
  })
})
