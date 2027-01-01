import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chooseLanguage, languageOptions } from '@/lib/languageChoice'
import { getStoredLanguage, getStoredRegion, setStoredRegion } from '@/lib/locale'

function fakeStorage() {
  const store: Record<string, string> = {}
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => { store[key] = value },
    removeItem: (key: string) => { delete store[key] },
  }
}

describe('languageChoice', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', fakeStorage())
    vi.stubGlobal('navigator', { languages: ['fr-CA'] })
  })

  afterEach(() => vi.unstubAllGlobals())

  describe('languageOptions', () => {
    it('offers Automatic with the language it gives, then each language under its own name', () => {
      expect(languageOptions()).toEqual([
        { value: '', label: 'Automatic (Français)' },
        { value: 'en', label: 'English' },
        { value: 'fr', label: 'Français' },
        { value: 'es', label: 'Español' },
      ])
    })

    it('names what the browser gives, not the saved choice', () => {
      chooseLanguage('es')
      expect(languageOptions()[0].label).toBe('Automatic (Français)')
    })

    it('names English when the browser asks for no language the app speaks', () => {
      vi.stubGlobal('navigator', { languages: ['ja-JP'] })
      expect(languageOptions()[0].label).toBe('Automatic (English)')
    })
  })

  describe('chooseLanguage', () => {
    it('saves the language in the browser and never a region', () => {
      expect(chooseLanguage('es').bcp47).toBe('es-CA')
      expect(getStoredLanguage()).toBe('es')
      expect(getStoredRegion()).toBeNull()
    })

    it('clears the saved language for Automatic and keeps the saved region', () => {
      setStoredRegion('GB')
      chooseLanguage('es')
      expect(chooseLanguage(null).bcp47).toBe('fr-GB')
      expect(getStoredLanguage()).toBeNull()
      expect(getStoredRegion()).toBe('GB')
    })
  })
})
