/**
 * Locale detection and management for OpenMaintenance.
 */

import { i18n } from '@lingui/core'
import { isCalendarDate, type CalendarDate } from '@/lib/calendar-date'

// The languages the app supports.
export const SUPPORTED_LANGUAGES = ['en', 'fr', 'es'] as const
export type Language = typeof SUPPORTED_LANGUAGES[number]

// A region is an ISO 3166-1 alpha-2 code; the server refuses the ones that are not in the table.
export type Region = string

export function isRegion(value: string): boolean {
  return /^[A-Z]{2}$/.test(value)
}

// The usual region for each language.
export const LANGUAGE_REGION: Record<Language, Region> = {
  en: 'US',
  fr: 'FR',
  es: 'ES',
}

// The region's main language in CLDR, for the unknown-pair rule.
function regionLanguage(region: Region): string {
  return new Intl.Locale(`und-${region}`).maximize().language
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
  return isRegion(stored) ? stored : null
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
    if (region && isRegion(region)) {
      return region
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

// localeInLanguage returns the locale of a language with the saved region.
export function localeInLanguage(language: Language): DetectedLocale {
  const region = getStoredRegion() ?? LANGUAGE_REGION[language]
  return { language, region, bcp47: `${language}-${region}` }
}

// getEffectiveLocale returns the locale to use, applying account/browser precedence.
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

// accountDiffersFromBrowser returns true if account locale differs from browser storage.
export function accountDiffersFromBrowser(accountLocale: AccountLocale): boolean {
  const storedLang = getStoredLanguage()
  const storedRegion = getStoredRegion()
  
  // Check if language differs (null means Automatic, which means use browser)
  const langDiffers = accountLocale.language !== null && accountLocale.language !== storedLang
  
  // Check if region differs (null means Automatic, which means use browser)
  const regionDiffers = accountLocale.region !== null && accountLocale.region !== storedRegion
  
  return langDiffers || regionDiffers
}

// copyAccountToBrowser copies non-null account locale choices to browser storage.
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

// getFirstPaintLocale returns the locale for first paint (browser saved choice only).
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

// prepareAccountLanguageChange updates html lang and returns the locale to activate.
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

/**
 * Shared formatters for dates, times, numbers, file sizes, and hours.
 * All formatters use native Intl APIs with CLDR data.
 * 
 * Unknown-pair rule: When Intl does not know the language-region pair (e.g., fr-US),
 * - dates keep the language's words and order (using language-LANGUAGE_REGION)
 * - numbers, times, file sizes, and hours use the region's own main locale (REGION_LANGUAGE-region)
 */

export function activeLocale(): Locale {
  const [subtag, region] = i18n.locale.split('-')
  const language = SUPPORTED_LANGUAGES.find(l => l === subtag) ?? 'en'
  return { language, region: region !== undefined && isRegion(region) ? region : LANGUAGE_REGION[language] }
}

export function compareNames(a: string | null | undefined, b: string | null | undefined, options?: Intl.CollatorOptions): number {
  return (a ?? '').localeCompare(b ?? '', activeLocale().language, options)
}

/**
 * Whether Intl has the pair: it silently drops the region of one it does not
 * know, such as fr-US.
 */
function isLocaleKnown(bcp47: string): boolean {
  try {
    const [language, region] = bcp47.split('-')
    const resolved = new Intl.DateTimeFormat(bcp47).resolvedOptions().locale.split('-')
    return resolved[0] === language && (region === undefined || resolved[1] !== undefined)
  } catch {
    return false
  }
}

/**
 * Get the effective locale for date formatting.
 * For unknown pairs, dates keep the language's words and order.
 */
function dateLocale(locale: Locale): string {
  const bcp47 = getLocaleString(locale)
  if (isLocaleKnown(bcp47)) {
    return bcp47
  }
  // Unknown pair: use language with its default region for dates
  return `${locale.language}-${LANGUAGE_REGION[locale.language]}`
}

/**
 * Get the effective locale for number/time formatting.
 * For unknown pairs, use the region's own main locale.
 */
function numberLocale(locale: Locale): string {
  const bcp47 = getLocaleString(locale)
  if (isLocaleKnown(bcp47)) {
    return bcp47
  }
  // Unknown pair: use region's main locale, in Latin digits
  return `${regionLanguage(locale.region)}-${locale.region}-u-nu-latn`
}

/**
 * Get the no-break space character.
 * U+00A0 is the Unicode no-break space.
 */
export const NBSP = '\u00A0'

/**
 * A day, the month in letters and the year, in the locale's order. For a
 * calendar date that may leave its year out, use formatCalendarDate.
 */
export function formatDate(date: Date, locale: Locale = activeLocale()): string {
  return new Intl.DateTimeFormat(dateLocale(locale), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC', // Calendar dates are timezone-safe
  }).format(date)
}

/**
 * Format a date with weekday, day, and full month name using the locale's conventions.
 * Example: "Thursday, December 24" for en-US, "jeudi 24 décembre" for fr-FR.
 * Calendar dates are timezone-safe (interpreted at UTC midnight).
 */
export function formatLongDate(date: Date, locale: Locale = activeLocale()): string {
  const effectiveLocale = dateLocale(locale)
  
  const formatter = new Intl.DateTimeFormat(effectiveLocale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })
  
  return formatter.format(date)
}

export function formatMonth(date: Date, locale: Locale = activeLocale()): string {
  return new Intl.DateTimeFormat(dateLocale(locale), { month: 'short', timeZone: 'UTC' }).format(date)
}

/**
 * Format a time using the locale's conventions.
 */
export function formatTime(date: Date, locale: Locale = activeLocale()): string {
  const effectiveLocale = numberLocale(locale)
  
  // Use short time format which includes hours and minutes
  const formatter = new Intl.DateTimeFormat(effectiveLocale, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: undefined, // Let the locale decide
  })
  
  return formatter.format(date)
}

/**
 * Format a number using the region's separators.
 */
export function formatNumber(value: number, locale: Locale = activeLocale()): string {
  const effectiveLocale = numberLocale(locale)
  
  // Maximum fraction digits based on the value
  // For integers, no decimals. For values with decimals, preserve them.
  const hasDecimals = !Number.isInteger(value)
  const formatter = new Intl.NumberFormat(effectiveLocale, {
    maximumFractionDigits: hasDecimals ? 2 : 0,
    minimumFractionDigits: hasDecimals ? 1 : 0,
  })
  
  return formatter.format(value)
}

/**
 * Unit prefixes for file sizes in different locales.
 * The same units as the equipment report (doc/gui/report.md).
 * For English: KB, MB, GB
 * For French: Ko, Mo, Go  
 * For Spanish: KB, MB, GB (same as English, as per existing report)
 */
const FILE_SIZE_UNITS: Record<Language, string[]> = {
  en: ['B', 'KB', 'MB', 'GB', 'TB'],
  fr: ['o', 'Ko', 'Mo', 'Go', 'To'],
  es: ['B', 'KB', 'MB', 'GB', 'TB'],
}

/**
 * Format a file size in bytes using the region's number separators
 * and a no-break space before the unit.
 */
export function formatFileSize(bytes: number | undefined, locale: Locale = activeLocale()): string {
  if (bytes == null || bytes < 0) return ''

  const units = FILE_SIZE_UNITS[locale.language]
  const precise = (value: number) => Number(value.toFixed(value < 10 ? 1 : 0))
  let value = bytes
  let unit = 0
  while (unit < units.length - 1 && (unit === 0 ? value : precise(value)) >= 1024) {
    value /= 1024
    unit++
  }
  const shown = unit === 0 ? value : precise(value)
  const decimals = unit > 0 && shown < 10 ? 1 : 0
  const formatter = new Intl.NumberFormat(numberLocale(locale), {
    maximumFractionDigits: decimals,
    minimumFractionDigits: decimals,
  })

  return `${formatter.format(shown)}${NBSP}${units[unit]}`
}

export function formatMegabytes(megabytes: number, locale: Locale = activeLocale()): string {
  return `${formatNumber(megabytes, locale)}${NBSP}${FILE_SIZE_UNITS[locale.language][2]}`
}

/**
 * Format hours using the region's number separators with a no-break space before "h".
 * Rounds to nearest integer.
 */
export function formatHours(hours: number | null | undefined, locale: Locale = activeLocale()): string {
  if (hours == null) return ''
  
  const rounded = Math.round(hours)
  const effectiveLocale = numberLocale(locale)
  
  const formatter = new Intl.NumberFormat(effectiveLocale, {
    maximumFractionDigits: 0,
  })
  
  const formattedNumber = formatter.format(rounded)
  return `${formattedNumber}${NBSP}h`
}

/**
 * Text shown for a calendar date using the locale's format and month names.
 * The month is always in letters, in the locale's order, and the year follows
 * the rule from gui/design.md: shown when the date is not in the current year,
 * or when it is more than 120 days ahead across New Year. Calendar dates are
 * timezone-safe: they are always interpreted at UTC midnight. '' when there
 * is none.
 */
export function formatCalendarDate(
  date: CalendarDate | null | undefined,
  now: Date = new Date(),
  locale: Locale = activeLocale(),
): string {
  if (date == null || !isCalendarDate(date)) return ''

  const utcDate = new Date(date + 'T00:00:00Z')
  // Whole days from the local today to the date
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  const gap = Math.round((utcDate.getTime() - today) / (24 * 60 * 60 * 1000))
  const showYear = utcDate.getUTCFullYear() !== now.getFullYear() && !(gap > 0 && gap <= 120)

  return new Intl.DateTimeFormat(dateLocale(locale), {
    day: 'numeric',
    month: 'short',
    year: showYear ? 'numeric' : undefined,
    timeZone: 'UTC',
  }).format(utcDate)
}
