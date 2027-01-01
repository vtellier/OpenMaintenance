import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { ResponseError } from '@generated/api/runtime'
import { changedNotes, checkReadings, readingChangedNote, withReadings } from '@/lib/readingChanged'
import type { ReadingReader } from '@/lib/readingChanged'

// The rule of saving over a reading that changed elsewhere (doc/gui/
// interventions.md, "Saving"): just before the save, the form reads its
// equipments again, and an untouched field whose reading changed stops it.

/** An equipment API that answers each equipment's reading now. */
function apiWith(readings: Record<number, number | null>): ReadingReader {
  return { getEquipment: async ({ id }) => ({ hours: readings[id], hoursUpdatedAt: null }) }
}

describe('checkReadings: the readings read again just before a save', () => {
  it('reports an untouched field whose reading was corrected elsewhere, with the reading now', async () => {
    const check = await checkReadings([{ equipmentId: 10, shown: 5000, typed: false }], apiWith({ 10: 500 }))
    expect(check).toMatchObject({ kind: 'read', changed: [10], readings: { 10: { hours: 500 } } })
  })

  it('gives when the reading was taken too, for the words that show its age', async () => {
    const api: ReadingReader = { getEquipment: async () => ({ hours: 500, hoursUpdatedAt: new Date('2026-06-24T10:00:00Z') }) }
    const check = await checkReadings([{ equipmentId: 10, shown: 5000, typed: false }], api)
    expect(check).toMatchObject({ readings: { 10: { hours: 500, hoursUpdatedAt: '2026-06-24T10:00:00.000Z' } } })
  })

  it('keeps a reading the user typed: the change of its equipment does not stop the save', async () => {
    const fields = [
      { equipmentId: 10, shown: 5000, typed: true },
      { equipmentId: 12, shown: 40, typed: false },
    ]
    const check = await checkReadings(fields, apiWith({ 10: 500, 12: 40 }))
    // Read again all the same, so the warning under the typed field compares with the reading now.
    expect(check).toMatchObject({ kind: 'read', changed: [], readings: { 10: { hours: 500 } } })
  })

  it('reads nothing when no field is left as prefilled: there is nothing to check', async () => {
    const unreachable: ReadingReader = { getEquipment: async () => { throw new Error('network down') } }
    expect(await checkReadings([{ equipmentId: 10, shown: 5000, typed: true }], unreachable))
      .toEqual({ kind: 'read', readings: {}, changed: [] })
    expect(await checkReadings([], unreachable)).toEqual({ kind: 'read', readings: {}, changed: [] })
  })

  it('fails when an equipment cannot be read, saying that nothing was saved', async () => {
    const unreachable: ReadingReader = { getEquipment: async () => { throw new Error('network down') } }
    expect(await checkReadings([{ equipmentId: 10, shown: 5000, typed: false }], unreachable))
      .toEqual({ kind: 'failed', reason: 'Could not check the hour meter, so nothing was saved. Try again.' })
  })

  it('says the browser is signed out when the read answers 401', async () => {
    const signedOut: ReadingReader = {
      getEquipment: async () => { throw new ResponseError(new Response('{"error":"Sign in"}', { status: 401 })) },
    }
    expect(await checkReadings([{ equipmentId: 10, shown: 5000, typed: false }], signedOut))
      .toEqual({ kind: 'failed', reason: 'You are signed out. Sign in in another tab, then save again.' })
  })
})

describe('readingChangedNote: what is said under the field that took the new reading', () => {
  it('names the new reading, on a page or in a form', () => {
    expect(readingChangedNote(500, 'page')).toBe('The reading changed to 500\u00a0h since you opened this page. Check it, then save again.')
    expect(readingChangedNote(500, 'form')).toBe('The reading changed to 500\u00a0h since you opened this form. Check it, then save again.')
  })

  it('says so when the equipment has no reading any more', () => {
    expect(readingChangedNote(null, 'page')).toBe('The reading was removed since you opened this page. Check it, then save again.')
  })
})

describe('changedNotes: the notes of a stopped save', () => {
  it('gives each changed field its note, by equipment', () => {
    const readings = { 10: { hours: 500 }, 12: { hours: 40 } }
    expect(changedNotes([10], readings, 'page')).toEqual({ 10: readingChangedNote(500, 'page') })
  })
})

describe('withReadings: the equipments as they are now', () => {
  it('gives the equipments read again their reading, and leaves the others', () => {
    const rows = [{ id: 10, name: 'Main Engine', hours: 5000 }, { id: 11, name: 'Winch', hours: 7 }]
    expect(withReadings(rows, { 10: { hours: 500 } }))
      .toEqual([{ id: 10, name: 'Main Engine', hours: 500 }, { id: 11, name: 'Winch', hours: 7 }])
  })
})

describe('the reading-changed texts resolve when called, so a language change changes them', () => {
  const FR = {
    'The reading changed to {hours} since you opened this page. Check it, then save again.':
      'La lecture est passée à {hours} depuis l’ouverture de cette page. Vérifiez-la, puis enregistrez à nouveau.',
    'The reading changed to {hours} since you opened this form. Check it, then save again.':
      'La lecture est passée à {hours} depuis l’ouverture de ce formulaire. Vérifiez-la, puis enregistrez à nouveau.',
    'The reading was removed since you opened this page. Check it, then save again.':
      'La lecture a été retirée depuis l’ouverture de cette page. Vérifiez-la, puis enregistrez à nouveau.',
    'The reading was removed since you opened this form. Check it, then save again.':
      'La lecture a été retirée depuis l’ouverture de ce formulaire. Vérifiez-la, puis enregistrez à nouveau.',
    'Could not check the hour meter, so nothing was saved. Try again.':
      'Impossible de vérifier le compteur horaire, donc rien n’a été enregistré. Réessayez.',
  }

  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: FR })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('resolves the note under the changed field in the language in use', () => {
    expect(readingChangedNote(500, 'page'))
      .toBe('La lecture est passée à 500\u00a0h depuis l’ouverture de cette page. Vérifiez-la, puis enregistrez à nouveau.')
    expect(readingChangedNote(500, 'form'))
      .toBe('La lecture est passée à 500\u00a0h depuis l’ouverture de ce formulaire. Vérifiez-la, puis enregistrez à nouveau.')
    expect(readingChangedNote(null, 'page'))
      .toBe('La lecture a été retirée depuis l’ouverture de cette page. Vérifiez-la, puis enregistrez à nouveau.')
    expect(readingChangedNote(null, 'form'))
      .toBe('La lecture a été retirée depuis l’ouverture de ce formulaire. Vérifiez-la, puis enregistrez à nouveau.')
  })

  it('resolves the reason of a failed read in the language in use', async () => {
    const unreachable: ReadingReader = { getEquipment: async () => { throw new Error('network down') } }
    expect(await checkReadings([{ equipmentId: 10, shown: 5000, typed: false }], unreachable))
      .toEqual({ kind: 'failed', reason: 'Impossible de vérifier le compteur horaire, donc rien n’a été enregistré. Réessayez.' })
  })
})
