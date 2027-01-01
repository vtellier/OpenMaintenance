import { i18n } from '@lingui/core'
import { ResponseError } from '@generated/api/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { deleteIntervention, prefill, save } from '@/lib/interventionForm'
import { undoBatch } from '@/lib/logWorkResult'
import { saveBatch } from '@/lib/logWorkSave'
import { bringBack, saveSetAside } from '@/lib/setAside'
import { deleteTask, newTaskForm, saveTask } from '@/lib/taskForm'

beforeEach(() => i18n.loadAndActivate({ locale: 'fr-FR', messages: fr }))
afterEach(() => i18n.loadAndActivate({ locale: 'en-US', messages: en }))

const refuses = (status: number, code: string, params?: object, extra?: object) => async (): Promise<never> => {
  throw new ResponseError(new Response(JSON.stringify({ error: 'The server sentence.', code, params, ...extra }), { status }))
}

const form = { ...newTaskForm(), name: 'x', monthsInterval: '6' }
const ctx = { equipments: [{ id: 1 }], tasks: [] }
const token = { interventions: [], equipments: [], tasks: [] }

describe('the task screens, in French', () => {
  it('adding and editing a task', async () => {
    const add = (code: string, params?: object) => saveTask(form, { equipmentId: 1, taskId: null, tracksHours: true }, 'b',
      { createTask: refuses(400, code, params), updateTask: refuses(400, code, params) })
    const edit = (code: string) => saveTask(form, { equipmentId: 1, taskId: 2, tracksHours: true }, 'b',
      { createTask: refuses(400, code), updateTask: refuses(400, code) })

    expect((await add('hours_interval_untracked')).failure)
      .toBe("Un intervalle en heures demande un équipement dont les heures sont suivies.")
    expect((await add('months_interval_too_small', { min: 1 })).failure).toBe("L'intervalle en mois doit être d'au moins 1.")
    expect((await edit('task_not_found')).failure).toBe('Tâche introuvable')
  })

  it('deleting a task that is already gone', async () => {
    expect(await deleteTask(2, { deleteTask: refuses(404, 'task_not_found') })).toBe('Tâche introuvable')
  })

  it('set aside and bring back', async () => {
    const api = (code: string, params?: object) =>
      ({ setTaskAside: refuses(400, code, params), bringBackTask: refuses(404, code) })

    expect((await saveSetAside(2, { reason: 'part' }, api('set_aside_note_too_long', { max: 100 }))).failure)
      .toBe('La précision ne doit pas dépasser 100 caractères.')
    expect((await saveSetAside(2, { reason: 'part' }, api('equipment_out_of_service'))).failure)
      .toBe("L'équipement est hors service.")
    expect((await bringBack(2, api('task_not_found'))).failure).toBe('Tâche introuvable')
  })
})

describe('the log work and history screens, in French', () => {
  it('a refused job of a batch, with its place', async () => {
    const api = { createInterventionBatch: refuses(400, 'intervention_date_future', undefined, { index: 2 }) }

    expect(await saveBatch('b', [], api))
      .toEqual({ kind: 'refused', index: 2, reason: 'La date ne peut pas être dans le futur.' })
  })

  it('undo, refused because something changed or a row is gone', async () => {
    const undo = (status: number, code: string) => undoBatch('b', token, { undoInterventionBatch: refuses(status, code) })

    expect(await undo(409, 'changed_since'))
      .toBe("Quelque chose a changé depuis. Supprimez plutôt ces interventions dans l'historique.")
    expect(await undo(404, 'task_not_found')).toBe('Tâche introuvable')
  })

  it('saving and deleting past work', async () => {
    const api = { createIntervention: refuses(400, 'intervention_date_future'), updateIntervention: refuses(400, 'task_not_found') }

    expect(await save(prefill({ new: { equipmentId: 1 } }, ctx), ctx, 'b', api))
      .toBe('La date ne peut pas être dans le futur.')
    expect(await deleteIntervention({ id: 7 }, { ...ctx, interventions: [] }, { deleteIntervention: refuses(404, 'intervention_not_found') }))
      .toEqual({ error: 'Intervention introuvable' })
  })
})
