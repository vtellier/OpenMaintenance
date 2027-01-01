import { i18n } from '@lingui/core'
import { ResponseError } from '@generated/api/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { EquipmentPhoto } from '@generated/api/models/EquipmentPhoto'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { deleteDocument, uploadDocument } from '@/lib/equipmentDocuments'
import { deleteSourcedPhoto, saveEquipmentPhotoOrder, stopUsingMainPhoto } from '@/lib/equipmentPhoto'
import { sendPhotos } from '@/lib/logWorkSave'
import { deletePhoto, setMainPhotoFrom, uploadPhotos } from '@/lib/photos'

beforeEach(() => i18n.loadAndActivate({ locale: 'fr-FR', messages: fr }))
afterEach(() => i18n.loadAndActivate({ locale: 'en-US', messages: en }))

const answer = (status: number, code: string, params?: object) =>
  new Response(JSON.stringify({ error: 'The server sentence.', code, params }), { status })
const refuses = (status: number, code: string, params?: object) => async (): Promise<never> => {
  throw new ResponseError(answer(status, code, params))
}

describe('photos and documents, in French', () => {
  it('a refused photo and a refused document', async () => {
    expect(await uploadPhotos([new Blob(['x'])], { upload: refuses(413, 'file_too_large', { max: 10 }) }))
      .toEqual(['Le fichier dépasse la limite de 10\u00a0Mo'])
    expect(await uploadDocument(7, new Blob(['x']), { uploadEquipmentFile: refuses(413, 'request_too_large', { max: 1 }) }))
      .toBe('La requête est trop volumineuse\u00a0: 1\u00a0Mo au maximum')
  })

  it('the photos that changed before their order was saved', async () => {
    expect(await saveEquipmentPhotoOrder(7, ['a.png'], { orderEquipmentPhotos: refuses(409, 'photos_changed') }))
      .toBe('Les photos ont changé. Fermez et réessayez.')
  })

  it('a main photo that is gone', async () => {
    const result = await setMainPhotoFrom('/api/equipments/7/photo', '/api/equipments/7/photo/a.png',
      async () => answer(400, 'photo_not_on_equipment'))

    expect(result).toEqual({ kind: 'error', message: 'Photo introuvable sur cet équipement' })
  })

  it('a photo of Log work refused', async () => {
    const api = {
      listInterventionFiles: async () => [],
      uploadInterventionFile: refuses(415, 'photo_unreadable'),
      copyInterventionFile: async () => [],
    }

    const [failed] = await sendPhotos([{ file: new Blob(['x']), key: 'k' }], [41], api)

    expect(failed.reason).toBe("Cette photo n'a pas pu être lue")
  })

  it('a refused delete of a photo or a document', async () => {
    const gone = refuses(404, 'file_not_found')
    expect(await deletePhoto('a.png', { list: gone, upload: gone, remove: gone })).toBe('Fichier introuvable')
    expect(await deleteDocument(7, 'a.pdf', { deleteEquipmentFile: gone })).toBe('Fichier introuvable')
    const apis = {
      equipments: { deleteEquipmentPhotoFile: gone },
      tasks: { deleteTaskFile: refuses(404, 'task_not_found') },
      interventions: { deleteInterventionFile: refuses(404, 'intervention_not_found') },
    }
    const photo = (type: string) => ({ name: 'a.png', source: { type, id: 7 } }) as EquipmentPhoto
    expect(await deleteSourcedPhoto(photo('equipment'), apis)).toBe('Fichier introuvable')
    expect(await deleteSourcedPhoto(photo('task'), apis)).toBe('Tâche introuvable')
    expect(await deleteSourcedPhoto(photo('intervention'), apis)).toBe('Intervention introuvable')
    expect(await stopUsingMainPhoto(7, { deleteEquipmentPhoto: refuses(404, 'equipment_not_found') }))
      .toBe('Équipement introuvable')
  })

  it('a write once signed out', async () => {
    const signedOut = 'Vous êtes déconnecté. Connectez-vous dans un autre onglet, puis enregistrez à nouveau.'
    const refused = refuses(401, 'sign_in_required')
    expect(await deleteDocument(7, 'a.pdf', { deleteEquipmentFile: refused })).toBe(signedOut)
    expect(await uploadDocument(7, new Blob(['x']), { uploadEquipmentFile: refused })).toBe(signedOut)
  })
})
