import { describe, expect, it } from 'vitest'
import enData from 'emoji-picker-element-data/en/emojibase/data.json?url'
import esData from 'emoji-picker-element-data/es/cldr/data.json?url'
import french from 'emoji-picker-element-data/fr/emojibase/data.json'
import frData from 'emoji-picker-element-data/fr/emojibase/data.json?url'
import { emojiPickerOf } from '@/lib/emojiPicker'

describe('emojiPickerOf', () => {
  it.each([
    ['en-US', 'en', enData, 'Search'],
    ['fr-FR', 'fr', frData, 'Rechercher'],
    ['es-US', 'es', esData, 'Buscar'],
  ])('loads the data and labels of the language of %s', (locale, language, dataSource, searchLabel) => {
    const picker = emojiPickerOf(locale)

    expect(picker.locale).toBe(language)
    expect(picker.dataSource).toBe(dataSource)
    expect(picker.strings.searchLabel).toBe(searchLabel)
  })

  it('has data in which "bateau" finds the boat in French', () => {
    expect(french.find(entry => entry.emoji === '⛵')?.tags).toContain('bateau')
  })
})
