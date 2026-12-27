/**
 * Locale detection and management for OpenMaintenance.
 *
 * See doc/localisation.md for the specification.
 */

// The languages the app supports.
export const SUPPORTED_LANGUAGES = ['en', 'fr', 'es'] as const
export type Language = typeof SUPPORTED_LANGUAGES[number]

// The regions the app supports.
export const SUPPORTED_REGIONS = ['US', 'GB', 'FR', 'CA', 'ES'] as const
export type Region = typeof SUPPORTED_REGIONS[number]

// The usual region for each language.
export const LANGUAGE_REGION: Record<Language, Region> = {
  en: 'US',
  fr: 'FR',
  es: 'ES',
}

// Storage keys for the browser's saved choices.
const LANGUAGE_STORAGE_KEY = 'openmaintenance:locale:language'
const REGION_STORAGE_KEY = 'openmaintenance:locale:region'

/**
 * A locale: language and region together, as a BCP 47 tag.
 */
export interface Locale {
  language: Language
  region: Region
}

/**
 * The result of detecting the locale: the language, region, and the full BCP 47 tag.
 */
export interface DetectedLocale extends Locale {
  /** The full BCP 47 tag, e.g. "en-US", "fr-FR". */
  bcp47: string
}

/**
 * Get the language saved in the browser, or null if none (Automatic).
 */
export function getStoredLanguage(): Language | null {
  if (typeof localStorage === 'undefined') return null
  const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY)
  if (stored === null) return null
  return SUPPORTED_LANGUAGES.includes(stored as Language) ? (stored as Language) : null
}

/**
 * Save the language choice in the browser.
 * Use null to clear (Automatic).
 */
export function setStoredLanguage(language: Language | null): void {
  if (typeof localStorage === 'undefined') return
  if (language === null) {
    localStorage.removeItem(LANGUAGE_STORAGE_KEY)
  } else {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, language)
  }
}

/**
 * Get the region saved in the browser, or null if none (Automatic).
 */
export function getStoredRegion(): Region | null {
  if (typeof localStorage === 'undefined') return null
  const stored = localStorage.getItem(REGION_STORAGE_KEY)
  if (stored === null) return null
  return SUPPORTED_REGIONS.includes(stored as Region) ? (stored as Region) : null
}

/**
 * Save the region choice in the browser.
 * Use null to clear (Automatic).
 */
export function setStoredRegion(region: Region | null): void {
  if (typeof localStorage === 'undefined') return
  if (region === null) {
    localStorage.removeItem(REGION_STORAGE_KEY)
  } else {
    localStorage.setItem(REGION_STORAGE_KEY, region)
  }
}

/**
 * Get the primary subtag from a language tag (e.g., "fr" from "fr-CA").
 */
function getPrimarySubtag(tag: string): string | null {
  const dashIndex = tag.indexOf('-')
  if (dashIndex === -1) return tag
  return tag.substring(0, dashIndex)
}

/**
 * Get the region from a language tag (e.g., "CA" from "fr-CA").
 */
function getRegionFromTag(tag: string): string | null {
  const dashIndex = tag.indexOf('-')
  if (dashIndex === -1 || dashIndex >= tag.length - 1) return null
  const region = tag.substring(dashIndex + 1)
  // Region can be like "CA" or "Hans" (script) or "Latn-CA" (script-region)
  // We only want the region part if it's a 2-letter country code
  if (/^[A-Z]{2}$/.test(region)) return region
  // Check for script-region like "Latn-CA"
  const parts = region.split('-')
  for (let i = parts.length - 1; i >= 0; i--) {
    if (/^[A-Z]{2}$/.test(parts[i])) return parts[i]
  }
  return null
}

/**
 * Detect the language from the browser's Accept-Language header.
 * Returns the first supported language based on primary subtag.
 * Returns null if none match.
 */
export function detectBrowserLanguage(browserLanguages?: string[]): Language | null {
  const languages = browserLanguages ?? (typeof navigator !== 'undefined' ? navigator.languages : [])
  for (const tag of languages) {
    const primary = getPrimarySubtag(tag)
    if (primary && SUPPORTED_LANGUAGES.includes(primary as Language)) {
      return primary as Language
    }
  }
  return null
}

/**
 * Detect the region from the browser's Accept-Language header.
 * Returns the first region from a supported language tag.
 * Returns null if none found.
 */
export function detectBrowserRegion(browserLanguages?: string[]): Region | null {
  const languages = browserLanguages ?? (typeof navigator !== 'undefined' ? navigator.languages : [])
  for (const tag of languages) {
    const region = getRegionFromTag(tag)
    if (region && SUPPORTED_REGIONS.includes(region as Region)) {
      return region as Region
    }
  }
  return null
}

/**
 * Detect the locale based on saved choices only.
 * For slice 1 of #387, browser detection is not active (see #397).
 * 
 * Order of detection for language:
 * 1. Saved choice in browser (if not Automatic)
 * 2. English (fallback)
 * 
 * Order of detection for region:
 * 1. Saved choice in browser (if not Automatic)
 * 2. Usual region for the detected language
 * 
 * @param browserLanguages - Optional browser languages for testing (unused in slice 1).
 *   If not provided, uses navigator.languages when available.
 */
export function detectLocale(browserLanguages?: string[]): DetectedLocale {
  // Detect language: saved choice or English only (no browser fallback until #397)
  let language: Language = 'en'
  const storedLanguage = getStoredLanguage()
  if (storedLanguage !== null) {
    language = storedLanguage
  }
  // No browser language detection for slice 1 - falls back to English

  // Detect region: saved choice or default for language (no browser fallback until #397)
  let region: Region = LANGUAGE_REGION[language]
  const storedRegion = getStoredRegion()
  if (storedRegion !== null) {
    region = storedRegion
  }
  // No browser region detection for slice 1 - falls back to language's usual region

  return {
    language,
    region,
    bcp47: `${language}-${region}`,
  }
}

/**
 * Get the locale string for use with Intl APIs.
 * Falls back to just the language if region is not available.
 */
export function getLocaleString(locale: Locale): string {
  return `${locale.language}-${locale.region}`
}

/**
 * Check if a locale detection result would result in English.
 * This is used for slice 1 where detection is written but not switched on.
 */
export function wouldUseEnglish(browserLanguages?: string[]): boolean {
  const storedLanguage = getStoredLanguage()
  if (storedLanguage !== null) {
    return storedLanguage === 'en'
  }
  const browserLanguage = detectBrowserLanguage(browserLanguages)
  if (browserLanguage !== null) {
    return browserLanguage === 'en'
  }
  return true // Fallback is English
}

/**
 * Change the language and activate it without reload.
 * This function:
 * - Saves the language choice in localStorage
 * - Updates the html lang attribute
 * - Loads and activates the new language's catalog
 * - Returns a function to call to force React to re-render with the new language
 * 
 * Note: For slice 1 of #387, region is set to the default for the language.
 * Full region support will be added in a later slice.
 */
export function prepareLanguageChange(language: Language): void {
  // Save the language choice
  setStoredLanguage(language)
  
  // Update the html lang attribute immediately
  document.documentElement.lang = language
}
