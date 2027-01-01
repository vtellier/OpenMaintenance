import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chooseLanguage, languageChosenHere, languageOptions, saveAccountLanguage } from '@/lib/languageChoice'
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

  describe('languageChosenHere', () => {
    it('is true once a language, Automatic included, was chosen on this page', () => {
      chooseLanguage(null)
      expect(languageChosenHere()).toBe(true)
    })
  })

  describe('saveAccountLanguage', () => {
    const signedIn = { kind: 'signed-in' as const, username: 'alice', admin: false, secondFactor: false, recoveryCodesLeft: null }

    function fakeApi(session = { open: false, account: { username: 'alice' } } as never) {
      return { getSession: vi.fn(async () => session), setAccountLocale: vi.fn(async () => {}) }
    }

    it('saves only the language in the account when signed in', async () => {
      const api = fakeApi()
      expect(await saveAccountLanguage('es', signedIn, api)).toBe(true)
      expect(api.setAccountLocale).toHaveBeenCalledWith({ setAccountLocaleRequest: { language: 'es' } })
    })

    it('clears the account choice for Automatic', async () => {
      const api = fakeApi()
      await saveAccountLanguage(null, signedIn, api)
      expect(api.setAccountLocale).toHaveBeenCalledWith({ setAccountLocaleRequest: { language: null } })
    })

    it('asks nothing of the server on an open instance', async () => {
      const api = fakeApi()
      expect(await saveAccountLanguage('es', { kind: 'open' }, api)).toBe(true)
      expect(api.getSession).not.toHaveBeenCalled()
      expect(api.setAccountLocale).not.toHaveBeenCalled()
    })

    it('reads the session when the page does not know it yet', async () => {
      const api = fakeApi()
      expect(await saveAccountLanguage('fr', null, api)).toBe(true)
      expect(api.setAccountLocale).toHaveBeenCalledOnce()
      const open = fakeApi({ open: true } as never)
      expect(await saveAccountLanguage('fr', null, open)).toBe(true)
      expect(open.setAccountLocale).not.toHaveBeenCalled()
    })

    it('says so when the account cannot be reached', async () => {
      const down = async () => { throw new Error('unreachable') }
      expect(await saveAccountLanguage('es', signedIn, { ...fakeApi(), setAccountLocale: down })).toBe(false)
      expect(await saveAccountLanguage('es', null, { ...fakeApi(), getSession: down })).toBe(false)
    })
  })
})
