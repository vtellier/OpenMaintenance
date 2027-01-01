import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chooseRegion, formatsExample, regionChosenHere, regionOptions, saveAccountRegion } from '@/lib/regionChoice'
import { formatNumber, getStoredLanguage, getStoredRegion, setStoredLanguage, subscribeStoredRegion } from '@/lib/locale'
import { REGION_CODES } from '@/lib/regions'

function fakeStorage() {
  const store: Record<string, string> = {}
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => { store[key] = value },
    removeItem: (key: string) => { delete store[key] },
  }
}

const NBSP = '\u00a0'

describe('regionChoice', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', fakeStorage())
    vi.stubGlobal('navigator', { languages: ['en-US'] })
  })

  afterEach(() => vi.unstubAllGlobals())

  describe('regionOptions', () => {
    const labels = (language: 'en' | 'fr' | 'es') => regionOptions({ language, region: 'US' }).slice(1).map(o => o.label)

    it('offers Automatic with the region it gives, then every region of the table', () => {
      const options = regionOptions({ language: 'en', region: 'FR' })
      expect(options[0]).toEqual({ value: '', label: 'Automatic (United States)' })
      expect(options.slice(1).map(o => o.value).sort()).toEqual([...REGION_CODES].sort())
      expect(options.find(o => o.value === 'FR')?.label).toBe('France')
    })

    it('names the usual region of the language when the browser gives none', () => {
      vi.stubGlobal('navigator', { languages: ['fr'] })
      expect(regionOptions({ language: 'fr', region: 'CA' })[0].label).toBe('Automatic (France)')
      expect(regionOptions({ language: 'es', region: 'CA' })[0].label).toBe('Automatic (España)')
    })

    it('names what the browser gives, not the saved choice', () => {
      chooseRegion('GB')
      expect(regionOptions({ language: 'en', region: 'GB' })[0].label).toBe('Automatic (United States)')
    })

    it('lists the names in alphabetical order by the rules of the language', () => {
      expect(labels('en').slice(0, 3)).toEqual(['Afghanistan', 'Åland Islands', 'Albania'])
      const french = labels('fr')
      expect(french.indexOf('Égypte')).toBeGreaterThan(french.indexOf('Dominique'))
      expect(french.indexOf('Égypte')).toBeLessThan(french.indexOf('Finlande'))
      expect(french.indexOf('États-Unis')).toBeLessThan(french.indexOf('France'))
      const spanish = labels('es')
      expect(spanish.indexOf('España')).toBeGreaterThan(spanish.indexOf('Eslovenia'))
      expect(spanish.indexOf('España')).toBeLessThan(spanish.indexOf('Estados Unidos'))
    })
  })

  describe('formatsExample', () => {
    it.each([
      ['en', 'US', `Apr 24, 2027 · 12,500${NBSP}h`],
      ['en', 'GB', `24 Apr 2027 · 12,500${NBSP}h`],
      ['fr', 'FR', `24 avr. 2027 · 12\u202f500${NBSP}h`],
      ['es', 'ES', `24 abr 2027 · 12.500${NBSP}h`],
    ] as const)('writes a date and a number as %s-%s does', (language, region, example) => {
      expect(formatsExample({ language, region })).toBe(example)
    })

    it('writes both for every region of the table', () => {
      for (const region of REGION_CODES) {
        for (const language of ['en', 'fr', 'es'] as const) {
          expect(formatsExample({ language, region }), `${language}-${region}`).toMatch(/2027.* · 1.*2.*500.h$/)
        }
      }
    })

    it('does not write numbers as the machine does when Intl has no data for the region', () => {
      vi.spyOn(Intl.NumberFormat, 'supportedLocalesOf').mockReturnValue([])
      expect(formatNumber(12500, { language: 'fr', region: 'US' })).toBe('12\u202f500')
      vi.restoreAllMocks()
    })
  })

  describe('chooseRegion', () => {
    it('saves the region in the browser and never a language', () => {
      expect(chooseRegion('GB').bcp47).toBe('en-GB')
      expect(getStoredRegion()).toBe('GB')
      expect(getStoredLanguage()).toBeNull()
    })

    it('clears the saved region for Automatic and keeps the saved language', () => {
      setStoredLanguage('es')
      chooseRegion('GB')
      expect(chooseRegion(null).bcp47).toBe('es-US')
      expect(getStoredRegion()).toBeNull()
      expect(getStoredLanguage()).toBe('es')
    })

    it('tells whoever shows the saved region', () => {
      const listener = vi.fn()
      const unsubscribe = subscribeStoredRegion(listener)
      chooseRegion('GB')
      unsubscribe()
      chooseRegion(null)
      expect(listener).toHaveBeenCalledOnce()
    })

    it('is true once a region, Automatic included, was chosen on this page', () => {
      chooseRegion(null)
      expect(regionChosenHere()).toBe(true)
    })
  })

  describe('saveAccountRegion', () => {
    const signedIn = { kind: 'signed-in' as const, username: 'alice', admin: false, secondFactor: false, recoveryCodesLeft: null }

    function fakeApi() {
      return { getSession: vi.fn(async () => ({ open: false, account: { username: 'alice' } }) as never), setAccountLocale: vi.fn(async () => {}) }
    }

    it('saves only the region in the account, and clears it for Automatic', async () => {
      const api = fakeApi()
      expect(await saveAccountRegion('GB', signedIn, api)).toBe(true)
      await saveAccountRegion(null, signedIn, api)
      expect(api.setAccountLocale.mock.calls).toEqual([
        [{ setAccountLocaleRequest: { region: 'GB' } }],
        [{ setAccountLocaleRequest: { region: null } }],
      ])
    })

    it('asks nothing of the server on an open instance', async () => {
      const api = fakeApi()
      expect(await saveAccountRegion('GB', { kind: 'open' }, api)).toBe(true)
      expect(api.setAccountLocale).not.toHaveBeenCalled()
    })

    it('says so when the account cannot be reached', async () => {
      const down = async () => { throw new Error('unreachable') }
      expect(await saveAccountRegion('GB', signedIn, { ...fakeApi(), setAccountLocale: down })).toBe(false)
    })
  })
})
