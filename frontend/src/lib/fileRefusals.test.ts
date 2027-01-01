import { i18n } from '@lingui/core'
import { ResponseError } from '@generated/api/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { uploadDocument } from '@/lib/equipmentDocuments'
import { saveEquipmentPhotoOrder } from '@/lib/equipmentPhoto'
import { sendPhotos } from '@/lib/logWorkSave'
import { setMainPhotoFrom, uploadPhotos } from '@/lib/photos'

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
      .toEqual(['Le fichier dépasse la limite de 10 Mo'])
    expect(await uploadDocument(7, new Blob(['x']), { uploadEquipmentFile: refuses(413, 'request_too_large', { max: 1 }) }))
      .toBe('La requête est trop volumineuse : 1 Mo au maximum')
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
})
