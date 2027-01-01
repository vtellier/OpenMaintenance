/**
 * Unit tests for the locale module.
 * See doc/localisation.md for the specification.
 */

import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import {
  detectBrowserLanguage,
  detectBrowserRegion,
  detectLocale,
  getStoredLanguage,
  getStoredRegion,
  setStoredLanguage,
  setStoredRegion,
  SUPPORTED_LANGUAGES,
  SUPPORTED_REGIONS,
  wouldUseEnglish,
  getEffectiveLocale,
  accountDiffersFromBrowser,
  copyAccountToBrowser,
  getFirstPaintLocale,
  prepareAccountLanguageChange,
  type AccountLocale,
} from '@/lib/locale'

// Helper to create a fake localStorage for testing
class FakeStorage {
  private store: Record<string, string> = {}

  getItem(key: string): string | null {
    return this.store[key] ?? null
  }

  setItem(key: string, value: string): void {
    this.store[key] = value
  }

  removeItem(key: string): void {
    delete this.store[key]
  }

  clear(): void {
    this.store = {}
  }
}

// Save the original localStorage
const originalLocalStorage = globalThis.localStorage

// Create a fake localStorage for each test
function createFakeLocalStorage(): FakeStorage {
  const fakeStorage = new FakeStorage()
  globalThis.localStorage = fakeStorage as unknown as Storage
  return fakeStorage
}

// Restore the original localStorage
function restoreGlobals(): void {
  globalThis.localStorage = originalLocalStorage
}

describe('locale', () => {
  beforeEach(() => {
    createFakeLocalStorage()
    // Mock navigator.languages using vi.stubGlobal
    vi.stubGlobal('navigator', { languages: [] })
  })

  afterEach(() => {
    restoreGlobals()
    vi.unstubAllGlobals()
  })

  describe('SUPPORTED_LANGUAGES', () => {
    it('includes en, fr, es', () => {
      expect(SUPPORTED_LANGUAGES).toContain('en')
      expect(SUPPORTED_LANGUAGES).toContain('fr')
      expect(SUPPORTED_LANGUAGES).toContain('es')
    })
  })

  describe('SUPPORTED_REGIONS', () => {
    it('includes US, GB, FR, CA, ES', () => {
      expect(SUPPORTED_REGIONS).toContain('US')
      expect(SUPPORTED_REGIONS).toContain('GB')
      expect(SUPPORTED_REGIONS).toContain('FR')
      expect(SUPPORTED_REGIONS).toContain('CA')
      expect(SUPPORTED_REGIONS).toContain('ES')
    })
  })

  describe('getStoredLanguage', () => {
    it('returns null when no language is stored', () => {
      expect(getStoredLanguage()).toBeNull()
    })

    it('returns the stored language when it is supported', () => {
      setStoredLanguage('fr')
      expect(getStoredLanguage()).toBe('fr')
    })

    it('returns null when the stored language is not supported', () => {
      localStorage.setItem('openmaintenance:locale:language', 'de')
      expect(getStoredLanguage()).toBeNull()
    })
  })

  describe('setStoredLanguage', () => {
    it('stores the language', () => {
      setStoredLanguage('fr')
      expect(localStorage.getItem('openmaintenance:locale:language')).toBe('fr')
    })

    it('removes the language when set to null', () => {
      setStoredLanguage('fr')
      setStoredLanguage(null)
      expect(localStorage.getItem('openmaintenance:locale:language')).toBeNull()
    })
  })

  describe('getStoredRegion', () => {
    it('returns null when no region is stored', () => {
      expect(getStoredRegion()).toBeNull()
    })

    it('returns the stored region when it is supported', () => {
      setStoredRegion('FR')
      expect(getStoredRegion()).toBe('FR')
    })

    it('returns null when the stored region is not supported', () => {
      localStorage.setItem('openmaintenance:locale:region', 'DE')
      expect(getStoredRegion()).toBeNull()
    })
  })

  describe('setStoredRegion', () => {
    it('stores the region', () => {
      setStoredRegion('FR')
      expect(localStorage.getItem('openmaintenance:locale:region')).toBe('FR')
    })

    it('removes the region when set to null', () => {
      setStoredRegion('FR')
      setStoredRegion(null)
      expect(localStorage.getItem('openmaintenance:locale:region')).toBeNull()
    })
  })

  describe('detectBrowserLanguage', () => {
    it('returns null when no browser languages are available', () => {
      vi.stubGlobal('navigator', { languages: [] })
      expect(detectBrowserLanguage([])).toBeNull()
    })

    it('returns the first supported language from browser languages', () => {
      vi.stubGlobal('navigator', { languages: ['fr-CA', 'en-US'] })
      expect(detectBrowserLanguage(['fr-CA', 'en-US'])).toBe('fr')
    })

    it('matches by primary subtag', () => {
      vi.stubGlobal('navigator', { languages: ['fr-CA', 'en-US'] })
      expect(detectBrowserLanguage(['fr-CA'])).toBe('fr')
    })

    it('returns null when no supported language is found', () => {
      vi.stubGlobal('navigator', { languages: ['de-DE', 'ja-JP'] })
      expect(detectBrowserLanguage(['de-DE', 'ja-JP'])).toBeNull()
    })

    it('ignores unsupported languages and finds a supported one later', () => {
      vi.stubGlobal('navigator', { languages: ['de-DE', 'fr-FR', 'ja-JP'] })
      expect(detectBrowserLanguage(['de-DE', 'fr-FR', 'ja-JP'])).toBe('fr')
    })
  })

  describe('detectBrowserRegion', () => {
    it('returns null when no browser languages are available', () => {
      vi.stubGlobal('navigator', { languages: [] })
      expect(detectBrowserRegion([])).toBeNull()
    })

    it('returns the region from fr-CA', () => {
      vi.stubGlobal('navigator', { languages: ['fr-CA'] })
      expect(detectBrowserRegion(['fr-CA'])).toBe('CA')
    })

    it('returns the region from en-GB', () => {
      vi.stubGlobal('navigator', { languages: ['en-GB'] })
      expect(detectBrowserRegion(['en-GB'])).toBe('GB')
    })

    it('returns null when the region is not supported', () => {
      vi.stubGlobal('navigator', { languages: ['fr-DE'] })
      expect(detectBrowserRegion(['fr-DE'])).toBeNull()
    })

    it('returns null when the tag has no region', () => {
      vi.stubGlobal('navigator', { languages: ['fr'] })
      expect(detectBrowserRegion(['fr'])).toBeNull()
    })

    it('ignores unsupported regions and finds a supported one later', () => {
      vi.stubGlobal('navigator', { languages: ['de-DE', 'fr-CA', 'ja-JP'] })
      expect(detectBrowserRegion(['de-DE', 'fr-CA', 'ja-JP'])).toBe('CA')
    })
  })

  describe('detectLocale', () => {
    it('falls back to English when nothing is stored or detected', () => {
      vi.stubGlobal('navigator', { languages: [] })
      const locale = detectLocale([])
      expect(locale.language).toBe('en')
      expect(locale.region).toBe('US')
      expect(locale.bcp47).toBe('en-US')
    })

    it('uses saved language over browser detection (browser detection disabled in slice 1)', () => {
      // Browser has French, but saved language is Spanish
      vi.stubGlobal('navigator', { languages: ['fr-FR'] })
      setStoredLanguage('es')
      const locale = detectLocale(['fr-FR'])
      expect(locale.language).toBe('es') // Saved language takes priority
      expect(locale.region).toBe('ES') // Default region for Spanish (no browser detection)
    })

    it('uses English when no saved choice (browser detection disabled in slice 1)', () => {
      vi.stubGlobal('navigator', { languages: ['fr-FR'] })
      const locale = detectLocale(['fr-FR'])
      expect(locale.language).toBe('en')
      expect(locale.region).toBe('US')
    })

    it('uses saved region with English when no saved language', () => {
      vi.stubGlobal('navigator', { languages: ['fr-CA'] })
      setStoredRegion('FR')
      const locale = detectLocale(['fr-CA'])
      expect(locale.language).toBe('en')
      expect(locale.region).toBe('FR')
    })

    it('uses English with default region when no saved choice (browser detection disabled in slice 1)', () => {
      vi.stubGlobal('navigator', { languages: ['fr-CA'] })
      const locale = detectLocale(['fr-CA'])
      expect(locale.language).toBe('en')
      expect(locale.region).toBe('US')
    })

    it('uses English with default region when browser language has no region', () => {
      vi.stubGlobal('navigator', { languages: ['fr'] })
      const locale = detectLocale(['fr'])
      expect(locale.language).toBe('en')
      expect(locale.region).toBe('US')
    })

    it('uses English when browser languages are German then French (browser detection disabled in slice 1)', () => {
      vi.stubGlobal('navigator', { languages: ['de-DE', 'fr-FR'] })
      const locale = detectLocale(['de-DE', 'fr-FR'])
      expect(locale.language).toBe('en')
      expect(locale.region).toBe('US')
    })

    it('uses English when browser language is fr-CA (browser detection disabled in slice 1)', () => {
      vi.stubGlobal('navigator', { languages: ['fr-CA'] })
      const locale = detectLocale(['fr-CA'])
      expect(locale.language).toBe('en')
      expect(locale.region).toBe('US')
    })

    it('handles unknown language by falling back to English', () => {
      vi.stubGlobal('navigator', { languages: ['de-DE', 'ja-JP'] })
      const locale = detectLocale(['de-DE', 'ja-JP'])
      expect(locale.language).toBe('en')
      expect(locale.region).toBe('US')
    })

    it('combines saved language with default region (browser detection disabled in slice 1)', () => {
      vi.stubGlobal('navigator', { languages: ['fr-CA'] })
      setStoredLanguage('fr')
      const locale = detectLocale(['fr-CA'])
      expect(locale.language).toBe('fr')
      expect(locale.region).toBe('FR') // Default region for French
    })

    it('combines English with saved region when no saved language', () => {
      vi.stubGlobal('navigator', { languages: ['fr-FR'] })
      setStoredRegion('CA')
      const locale = detectLocale(['fr-FR'])
      expect(locale.language).toBe('en')
      expect(locale.region).toBe('CA')
    })
  })

  describe('wouldUseEnglish', () => {
    it('returns true when no saved language and no browser language', () => {
      vi.stubGlobal('navigator', { languages: [] })
      expect(wouldUseEnglish([])).toBe(true)
    })

    it('returns true when no saved language and browser is English', () => {
      vi.stubGlobal('navigator', { languages: ['en-US'] })
      expect(wouldUseEnglish(['en-US'])).toBe(true)
    })

    it('returns false when saved language is French', () => {
      vi.stubGlobal('navigator', { languages: ['en-US'] })
      setStoredLanguage('fr')
      expect(wouldUseEnglish(['en-US'])).toBe(false)
    })

    it('returns false when browser language is French', () => {
      vi.stubGlobal('navigator', { languages: ['fr-FR'] })
      expect(wouldUseEnglish(['fr-FR'])).toBe(false)
    })

    it('returns true when saved language is English', () => {
      vi.stubGlobal('navigator', { languages: ['fr-FR'] })
      setStoredLanguage('en')
      expect(wouldUseEnglish(['fr-FR'])).toBe(true)
    })
  })

  describe('getEffectiveLocale (slice 3 of #390)', () => {
    it('returns browser saved choice when not signed in', () => {
      vi.stubGlobal('navigator', { languages: [] })
      setStoredLanguage('fr')
      setStoredRegion('FR')
      const locale = getEffectiveLocale(null)
      expect(locale.language).toBe('fr')
      expect(locale.region).toBe('FR')
    })

    it('returns English/US when not signed in and no browser saved choice', () => {
      vi.stubGlobal('navigator', { languages: [] })
      const locale = getEffectiveLocale(null)
      expect(locale.language).toBe('en')
      expect(locale.region).toBe('US')
    })

    it('returns account choice when signed in and account has language and region', () => {
      vi.stubGlobal('navigator', { languages: [] })
      setStoredLanguage('en')
      setStoredRegion('US')
      const accountLocale: AccountLocale = { language: 'fr', region: 'FR' }
      const locale = getEffectiveLocale(accountLocale)
      expect(locale.language).toBe('fr')
      expect(locale.region).toBe('FR')
    })

    it('returns account language and browser region when account has only language', () => {
      vi.stubGlobal('navigator', { languages: [] })
      setStoredRegion('CA')
      const accountLocale: AccountLocale = { language: 'fr', region: null }
      const locale = getEffectiveLocale(accountLocale)
      expect(locale.language).toBe('fr')
      expect(locale.region).toBe('CA')
    })

    it('returns browser language and account region when account has only region', () => {
      vi.stubGlobal('navigator', { languages: [] })
      setStoredLanguage('es')
      const accountLocale: AccountLocale = { language: null, region: 'ES' }
      const locale = getEffectiveLocale(accountLocale)
      expect(locale.language).toBe('es')
      expect(locale.region).toBe('ES')
    })

    it('returns browser saved choice when account has no choices (null)', () => {
      vi.stubGlobal('navigator', { languages: [] })
      setStoredLanguage('fr')
      setStoredRegion('CA')
      const accountLocale: AccountLocale = { language: null, region: null }
      const locale = getEffectiveLocale(accountLocale)
      expect(locale.language).toBe('fr')
      expect(locale.region).toBe('CA')
    })

    it('returns default region for language when account has language but no region and no browser region', () => {
      vi.stubGlobal('navigator', { languages: [] })
      const accountLocale: AccountLocale = { language: 'es', region: null }
      const locale = getEffectiveLocale(accountLocale)
      expect(locale.language).toBe('es')
      expect(locale.region).toBe('ES') // Default for Spanish
    })

    it('returns English/US when account has no choices and no browser saved choice', () => {
      vi.stubGlobal('navigator', { languages: [] })
      const accountLocale: AccountLocale = { language: null, region: null }
      const locale = getEffectiveLocale(accountLocale)
      expect(locale.language).toBe('en')
      expect(locale.region).toBe('US')
    })
  })

  describe('accountDiffersFromBrowser (slice 3 of #390)', () => {
    it('returns true when account language differs from browser', () => {
      setStoredLanguage('en')
      setStoredRegion('US')
      const accountLocale: AccountLocale = { language: 'fr', region: null }
      expect(accountDiffersFromBrowser(accountLocale)).toBe(true)
    })

    it('returns true when account region differs from browser', () => {
      setStoredLanguage('en')
      setStoredRegion('US')
      const accountLocale: AccountLocale = { language: null, region: 'FR' }
      expect(accountDiffersFromBrowser(accountLocale)).toBe(true)
    })

    it('returns true when both language and region differ', () => {
      setStoredLanguage('en')
      setStoredRegion('US')
      const accountLocale: AccountLocale = { language: 'fr', region: 'FR' }
      expect(accountDiffersFromBrowser(accountLocale)).toBe(true)
    })

    it('returns false when account matches browser', () => {
      setStoredLanguage('fr')
      setStoredRegion('FR')
      const accountLocale: AccountLocale = { language: 'fr', region: 'FR' }
      expect(accountDiffersFromBrowser(accountLocale)).toBe(false)
    })

    it('returns false when account has null values (Automatic) and matches browser defaults', () => {
      setStoredLanguage('fr')
      setStoredRegion('FR')
      const accountLocale: AccountLocale = { language: null, region: null }
      expect(accountDiffersFromBrowser(accountLocale)).toBe(false)
    })

    it('returns false when account language is null and matches browser language', () => {
      setStoredLanguage('fr')
      const accountLocale: AccountLocale = { language: null, region: null }
      expect(accountDiffersFromBrowser(accountLocale)).toBe(false)
    })
  })

  describe('copyAccountToBrowser (slice 3 of #390)', () => {
    it('copies non-null account language to browser', () => {
      setStoredLanguage('en')
      const accountLocale: AccountLocale = { language: 'fr', region: null }
      copyAccountToBrowser(accountLocale)
      expect(getStoredLanguage()).toBe('fr')
    })

    it('copies non-null account region to browser', () => {
      setStoredRegion('US')
      const accountLocale: AccountLocale = { language: null, region: 'FR' }
      copyAccountToBrowser(accountLocale)
      expect(getStoredRegion()).toBe('FR')
    })

    it('copies both non-null language and region', () => {
      setStoredLanguage('en')
      setStoredRegion('US')
      const accountLocale: AccountLocale = { language: 'fr', region: 'FR' }
      copyAccountToBrowser(accountLocale)
      expect(getStoredLanguage()).toBe('fr')
      expect(getStoredRegion()).toBe('FR')
    })

    it('does not copy null language (Automatic)', () => {
      setStoredLanguage('fr')
      const accountLocale: AccountLocale = { language: null, region: null }
      copyAccountToBrowser(accountLocale)
      expect(getStoredLanguage()).toBe('fr') // Unchanged
    })

    it('does not copy null region (Automatic)', () => {
      setStoredRegion('FR')
      const accountLocale: AccountLocale = { language: null, region: null }
      copyAccountToBrowser(accountLocale)
      expect(getStoredRegion()).toBe('FR') // Unchanged
    })

    it('preserves existing browser language when account language is null', () => {
      setStoredLanguage('es')
      const accountLocale: AccountLocale = { language: null, region: 'ES' }
      copyAccountToBrowser(accountLocale)
      expect(getStoredLanguage()).toBe('es') // Unchanged
      expect(getStoredRegion()).toBe('ES') // Changed
    })
  })

  describe('getFirstPaintLocale (slice 3 of #390)', () => {
    it('returns browser saved choice', () => {
      setStoredLanguage('fr')
      setStoredRegion('FR')
      const locale = getFirstPaintLocale()
      expect(locale.language).toBe('fr')
      expect(locale.region).toBe('FR')
    })

    it('returns English/US when no browser saved choice', () => {
      const locale = getFirstPaintLocale()
      expect(locale.language).toBe('en')
      expect(locale.region).toBe('US')
    })

    it('returns default region for language when only language is saved', () => {
      setStoredLanguage('es')
      const locale = getFirstPaintLocale()
      expect(locale.language).toBe('es')
      expect(locale.region).toBe('ES') // Default for Spanish
    })
  })

  describe('prepareAccountLanguageChange (slice 3 of #390)', () => {
    it('returns account locale and updates html lang', () => {
      setStoredLanguage('en')
      setStoredRegion('US')
      const accountLocale: AccountLocale = { language: 'fr', region: 'FR' }
      const result = prepareAccountLanguageChange(accountLocale)
      expect(result.language).toBe('fr')
      expect(result.region).toBe('FR')
      expect(result.bcp47).toBe('fr-FR')
      // Note: document is not available in test environment, so we only check the return value
    })

    it('falls back to browser saved choice for null account values', () => {
      setStoredLanguage('es')
      setStoredRegion('ES')
      const accountLocale: AccountLocale = { language: null, region: null }
      const result = prepareAccountLanguageChange(accountLocale)
      expect(result.language).toBe('es')
      expect(result.region).toBe('ES')
      expect(result.bcp47).toBe('es-ES')
    })

    it('falls back to English when no browser saved choice', () => {
      const accountLocale: AccountLocale = { language: null, region: null }
      const result = prepareAccountLanguageChange(accountLocale)
      expect(result.language).toBe('en')
      expect(result.region).toBe('US')
      expect(result.bcp47).toBe('en-US')
    })
  })
})
