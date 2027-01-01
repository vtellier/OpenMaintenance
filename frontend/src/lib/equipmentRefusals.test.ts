import { i18n } from '@lingui/core'
import { ResponseError } from '@generated/api/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { deleteEquipment, editFormOf, saveEdit, saveNewEquipment, newEquipmentForm } from '@/lib/equipmentForm'
import { changeGroupIcon, deleteGroup, renameGroup, saveNewGroup } from '@/lib/groupForm'
import { saveReadMeters } from '@/lib/hourMeters'
import { saveCorrection, saveHoursUpdate } from '@/lib/hoursForm'
import { writeFailureMessage } from '@/lib/writeFailure'

beforeEach(() => i18n.loadAndActivate({ locale: 'fr-FR', messages: fr }))
afterEach(() => i18n.loadAndActivate({ locale: 'en-US', messages: en }))

const refusal = (status: number, code: string, params?: object) =>
  new ResponseError(new Response(JSON.stringify({ error: 'The server sentence.', code, params }), { status }))
const refuses = (status: number, code: string, params?: object) => async (): Promise<never> => {
  throw refusal(status, code, params)
}

describe('the equipment screens, in French', () => {
  it('adding and editing an equipment', async () => {
    expect(await saveNewEquipment({ ...newEquipmentForm(), name: 'x' }, 'b', { createEquipment: refuses(400, 'hours_negative') }))
      .toBe('Les heures ne peuvent pas être négatives.')
    const edit = (code: string) => saveEdit(editFormOf({ name: 'x' }), 1,
      { equipments: { updateEquipment: refuses(400, code) }, tasks: { listTasksByEquipment: async () => [] } }, true)
    expect(await edit('decommissioning_future'))
      .toEqual({ error: 'La date «\u00a0Hors service depuis\u00a0» ne peut pas être dans le futur.' })
    expect(await edit('decommissioning_before_commissioning'))
      .toEqual({ error: 'La date «\u00a0Hors service depuis\u00a0» ne peut pas précéder la date «\u00a0En service depuis\u00a0».' })
    expect(await edit('group_not_found')).toEqual({ error: 'Groupe introuvable' })
  })

  it('deleting an equipment that is already gone', async () => {
    expect(await deleteEquipment(1, { deleteEquipment: refuses(404, 'equipment_not_found') }))
      .toBe('Équipement introuvable')
  })

  it('the groups', async () => {
    expect(await saveNewGroup({ name: 'x', icon: 'a' }, 'b', { createGroup: refuses(409, 'group_name_taken') }))
      .toEqual({ error: 'Un groupe porte déjà ce nom.' })
    expect(await renameGroup({ id: 1 }, 'x', { updateGroup: refuses(400, 'name_required') })).toBe('Le nom est obligatoire')
    expect(await changeGroupIcon({ id: 1, name: 'x' }, 'a', { updateGroup: refuses(404, 'group_not_found') }))
      .toBe('Groupe introuvable')
    expect(await deleteGroup({ id: 1 }, { deleteGroup: refuses(404, 'group_not_found') })).toBe('Groupe introuvable')
  })

  it('the readings, in the reader\'s formats', async () => {
    const lower = { updateEquipmentHours: refuses(400, 'reading_lower', { current: 12500 }) }
    const text = 'Les heures ne peuvent pas être inférieures au relevé actuel (12\u202f500\u00a0h)'
    expect(await saveHoursUpdate({ currentHours: 1, newHours: 2 }, 1, lower)).toBe(text)
    expect((await saveReadMeters({ readings: { 1: '2' } }, [{ id: 1 }], lower)).failures)
      .toEqual([{ equipmentId: 1, reason: text }])
    expect(await saveCorrection(2, 1, { correctEquipmentHours: refuses(400, 'hours_not_tracked') }))
      .toBe("Le compteur d'heures de cet équipement n'est pas suivi.")
  })

  it('an hour-meter replacement, with its date and its reading', async () => {
    const say = (code: string, params?: object) => writeFailureMessage(refusal(400, code, params), 'x', 'y')
    expect(await say('replacement_untracked'))
      .toBe("Un remplacement de compteur demande un équipement dont les heures sont suivies.")
    expect(await say('replacement_date_taken'))
      .toBe('Cet équipement a déjà un remplacement de compteur à cette date.')
    expect(await say('replacement_strands_readings', { count: 1 }))
      .toBe('1 intervention de cet équipement a un relevé hors de la période de compteur que ce remplacement lui donnerait.')
    expect(await say('replacement_strands_readings', { count: 2 }))
      .toBe('2 interventions de cet équipement ont des relevés hors de la période de compteur que ce remplacement leur donnerait.')
    expect(await say('hours_below_new_counter', { hours: 1500, date: '2014-05-27' }))
      .toBe('Le relevé ne peut pas être inférieur à 1\u202f500\u00a0h, le premier relevé du nouveau compteur lors du remplacement du compteur le 27 mai 2014.')
    expect(await say('hours_above_old_counter', { hours: 1500, date: '2014-05-27' }))
      .toBe("Le relevé ne peut pas être supérieur à 1\u202f500\u00a0h, le dernier relevé de l'ancien compteur lors du remplacement du compteur le 27 mai 2014.")
  })
})
