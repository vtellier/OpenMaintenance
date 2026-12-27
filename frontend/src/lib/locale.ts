/**
 * Locale detection and management for OpenMaintenance.
 *
 * See doc/localisation.md for the specification.
 * 
 * Slice 3 of #390: Account/browser locale precedence.
 * - Account language/region wins over browser saved choice
 * - Account choice is copied to browser storage once session is read
 * - First paint uses browser copy
 * - If account differs, switch at most once using dynamic catalog activation
 * - Sign out keeps browser copy
 * - An account with no choice follows the browser's existing saved choice
 * - No browser detection is saved (browser detection inactive until #397)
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
 * Account locale from the session.
 * Both are nullable when not chosen (Automatic).
 */
export interface AccountLocale {
  language: Language | null
  region: Region | null
}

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
  
  // Update the html lang attribute immediately (only in browser environment)
  if (typeof document !== 'undefined') {
    document.documentElement.lang = language
  }
}

/**
 * Slice 3 of #390: Account/browser locale precedence functions.
 * 
 * These functions implement the precedence rules where account locale wins
 * over browser saved choice, and account choices are copied to browser storage.
 */

/**
 * Get the effective locale, applying account/browser precedence.
 * 
 * Precedence (from doc/localisation.md "Where the choice is kept"):
 * 1. Account's choice (when signed in and available)
 * 2. Browser's saved choice (from localStorage)
 * 3. Default to English with US region
 * 
 * Note: Browser detection from navigator.languages is NOT used (inactive until #397).
 * Only saved choices from localStorage are used for the browser fallback.
 * 
 * @param accountLocale - The account's language and region from the session, or null if not signed in
 * @returns The effective locale to use
 */
export function getEffectiveLocale(accountLocale: AccountLocale | null): DetectedLocale {
  let language: Language
  let region: Region

  // If signed in and account has choices, they win
  if (accountLocale !== null) {
    if (accountLocale.language !== null) {
      language = accountLocale.language
    } else {
      // Account has no language choice - follow browser saved choice
      const storedLang = getStoredLanguage()
      language = storedLang ?? 'en'
    }
    
    if (accountLocale.region !== null) {
      region = accountLocale.region
    } else {
      // Account has no region choice - follow browser saved choice
      const storedRegion = getStoredRegion()
      region = storedRegion ?? LANGUAGE_REGION[language]
    }
  } else {
    // Not signed in - use browser saved choice
    const storedLang = getStoredLanguage()
    language = storedLang ?? 'en'
    
    const storedRegion = getStoredRegion()
    region = storedRegion ?? LANGUAGE_REGION[language]
  }

  return {
    language,
    region,
    bcp47: `${language}-${region}`,
  }
}

/**
 * Check if the account locale differs from what's stored in the browser.
 * Used to determine if we need to copy account choices to browser storage.
 * 
 * @param accountLocale - The account's language and region from the session
 * @returns true if account locale differs from browser storage
 */
export function accountDiffersFromBrowser(accountLocale: AccountLocale): boolean {
  const storedLang = getStoredLanguage()
  const storedRegion = getStoredRegion()
  
  // Check if language differs (null means Automatic, which means use browser)
  const langDiffers = accountLocale.language !== null && accountLocale.language !== storedLang
  
  // Check if region differs (null means Automatic, which means use browser)
  const regionDiffers = accountLocale.region !== null && accountLocale.region !== storedRegion
  
  return langDiffers || regionDiffers
}

/**
 * Copy account locale choices to browser storage.
 * Only copies non-null values (explicit choices).
 * Null values in account mean "Automatic" which means follow browser.
 * 
 * This implements: "The account's choice is copied to the browser when the session is read"
 * from doc/localisation.md.
 * 
 * @param accountLocale - The account's language and region from the session
 */
export function copyAccountToBrowser(accountLocale: AccountLocale): void {
  // Copy language choice if explicitly set (not null/Automatic)
  if (accountLocale.language !== null) {
    setStoredLanguage(accountLocale.language)
  }
  
  // Copy region choice if explicitly set (not null/Automatic)
  if (accountLocale.region !== null) {
    setStoredRegion(accountLocale.region)
  }
}

/**
 * Get the effective locale for the initial paint (before session is read).
 * This uses only the browser's saved choices, not the account.
 * 
 * @returns The locale for first paint
 */
export function getFirstPaintLocale(): DetectedLocale {
  const storedLang = getStoredLanguage()
  const language: Language = storedLang ?? 'en'
  
  const storedRegion = getStoredRegion()
  const region: Region = storedRegion ?? LANGUAGE_REGION[language]
  
  return {
    language,
    region,
    bcp47: `${language}-${region}`,
  }
}

/**
 * Prepare a language change from account locale.
 * This is called when account locale differs from browser and we need to switch.
 * 
 * It updates the html lang attribute and returns the locale to activate.
 * 
 * @param accountLocale - The account's language and region
 * @returns The DetectedLocale to activate
 */
export function prepareAccountLanguageChange(accountLocale: AccountLocale): DetectedLocale {
  const language = accountLocale.language ?? getStoredLanguage() ?? 'en'
  const region = accountLocale.region ?? getStoredRegion() ?? LANGUAGE_REGION[language]
  
  // Update html lang attribute (only in browser environment)
  if (typeof document !== 'undefined') {
    document.documentElement.lang = language
  }
  
  return {
    language,
    region,
    bcp47: `${language}-${region}`,
  }
}
