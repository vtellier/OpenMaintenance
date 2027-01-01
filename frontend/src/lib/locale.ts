/**
 * Locale detection and management for OpenMaintenance.
 */

// The languages the app supports.
export const SUPPORTED_LANGUAGES = ['en', 'fr', 'es'] as const
export type Language = typeof SUPPORTED_LANGUAGES[number]

// The regions the app supports.
export const SUPPORTED_REGIONS = ['US', 'GB', 'FR', 'CA', 'ES', 'MX'] as const
export type Region = typeof SUPPORTED_REGIONS[number]

// The usual region for each language.
export const LANGUAGE_REGION: Record<Language, Region> = {
  en: 'US',
  fr: 'FR',
  es: 'ES',
}

// The region's own main locale for the unknown-pair rule.
// For a region, the main locale is the language associated with that region.
// Conservative choice: use the region's most common language.
// US -> en, GB -> en, FR -> fr, CA -> fr (French Canada), ES -> es, MX -> es
export const REGION_LANGUAGE: Record<Region, Language> = {
  US: 'en',
  GB: 'en',
  FR: 'fr',
  CA: 'fr',
  ES: 'es',
  MX: 'es',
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

/**
 * Check if a BCP 47 locale tag is known/supported by Intl.
 * Returns true if the locale is supported, false if Intl silently falls back.
 * 
 * Conservative approach: a locale is "known" if Intl resolves it to the same
 * language-region pair (or keeps the region). If the region is dropped or
 * the language changes, it's not a known pair.
 */
function isLocaleKnown(bcp47: string): boolean {
  try {
    const formatter = new Intl.DateTimeFormat(bcp47, { year: 'numeric', month: 'numeric', day: 'numeric' })
    const resolved = formatter.resolvedOptions().locale
    
    // Parse the requested locale
    const requestedParts = bcp47.split('-')
    const requestedLang = requestedParts[0]
    const requestedRegion = requestedParts.length > 1 ? requestedParts[1] : null
    
    // Parse the resolved locale
    const resolvedParts = resolved.split('-')
    const resolvedLang = resolvedParts[0]
    const resolvedRegion = resolvedParts.length > 1 ? resolvedParts[1] : null
    
    // The locale is known if:
    // 1. The language matches, AND
    // 2. Either no region was requested, OR the resolved locale has a region
    //    (it may be different due to canonicalization, but as long as there's a region, it's known)
    // 
    // Actually, for our purposes, we need to detect when Intl silently substitutes
    // a different region's conventions. The spec says: "When Intl does not know the pair"
    // 
    // Conservative choice: check if the resolved locale has the same language AND
    // if a region was requested, check if the resolved locale also has a region.
    // If the region is dropped (e.g., fr-US -> fr), it's not known.
    
    if (requestedLang !== resolvedLang) {
      return false
    }
    
    // If we requested a region but the resolved locale doesn't have one,
    // the pair is not known (Intl fell back to language-only)
    if (requestedRegion !== null && resolvedRegion === null) {
      return false
    }
    
    return true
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
  // Unknown pair: use region's main locale
  const regionLang = REGION_LANGUAGE[locale.region]
  return `${regionLang}-${locale.region}`
}

/**
 * Get the no-break space character.
 * U+00A0 is the Unicode no-break space.
 */
export const NBSP = '\u00A0'

/**
 * Format a date with month in letters, using the locale's order.
 * The year is included following the existing year rule from gui/design.md:
 * - Year is shown when the date is not in the current year
 * - Year is shown for dates in the next 120 days across New Year
 * 
 * However, for this slice, we keep it simple: always show day and month with letters.
 * The existing year rule is applied at a higher level.
 */
export function formatDate(date: Date, locale: Locale): string {
  const effectiveLocale = dateLocale(locale)
  
  // Use month: 'short' for abbreviated month name (Apr, avr., abr)
  // Use day: 'numeric' for day of month
  // We want the format to follow the locale's order
  const formatter = new Intl.DateTimeFormat(effectiveLocale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC', // Calendar dates are timezone-safe
  })
  
  return formatter.format(date)
}

/**
 * Format a date with weekday, day, and full month name using the locale's conventions.
 * Example: "Thursday, December 24" for en-US, "jeudi 24 décembre" for fr-FR.
 * Calendar dates are timezone-safe (interpreted at UTC midnight).
 */
export function formatLongDate(date: Date, locale: Locale): string {
  const effectiveLocale = dateLocale(locale)
  
  const formatter = new Intl.DateTimeFormat(effectiveLocale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })
  
  return formatter.format(date)
}

/**
 * Format a time using the locale's conventions.
 */
export function formatTime(date: Date, locale: Locale): string {
  const effectiveLocale = numberLocale(locale)
  
  // Use short time format which includes hours and minutes
  const formatter = new Intl.DateTimeFormat(effectiveLocale, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: undefined, // Let the locale decide
    timeZone: 'UTC',
  })
  
  return formatter.format(date)
}

/**
 * Format a number using the region's separators.
 */
export function formatNumber(value: number, locale: Locale): string {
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
 * Conservative choice: use standard IEC prefixes.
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
export function formatFileSize(bytes: number | undefined, locale: Locale): string {
  if (bytes == null || bytes < 0) return ''
  
  const units = FILE_SIZE_UNITS[locale.language]
  let value: number
  let unitIndex = 0
  
  if (bytes < 1024) {
    value = bytes
  } else if (bytes < 1024 * 1024) {
    value = bytes / 1024
    unitIndex = 1
  } else if (bytes < 1024 * 1024 * 1024) {
    value = bytes / (1024 * 1024)
    unitIndex = 2
  } else {
    value = bytes / (1024 * 1024 * 1024)
    unitIndex = 3
  }
  
  // Round to appropriate precision
  let rounded: number
  if (value < 10) {
    // Show one decimal below 10
    rounded = Number(value.toFixed(1))
  } else if (value < 100) {
    // Check if rounding carries to 10
    const rounded1 = Number(value.toFixed(1))
    if (rounded1 >= 10) {
      value = rounded1 / 1024
      unitIndex++
      rounded = Number(value.toFixed(1))
    } else {
      rounded = rounded1
    }
  } else {
    // Show as integer
    rounded = Math.round(value)
    // Check if it carries to next unit
    if (rounded >= 1024 && unitIndex < units.length - 1) {
      rounded = rounded / 1024
      unitIndex++
    }
  }
  
  // Format the number part with locale separators
  const effectiveLocale = numberLocale(locale)
  const numberFormatter = new Intl.NumberFormat(effectiveLocale, {
    maximumFractionDigits: rounded === Math.floor(rounded) ? 0 : 1,
    minimumFractionDigits: rounded === Math.floor(rounded) ? 0 : 1,
  })
  const formattedNumber = numberFormatter.format(rounded)
  
  const unit = units[unitIndex]
  return `${formattedNumber}${NBSP}${unit}`
}

/**
 * Format hours using the region's number separators with a no-break space before "h".
 * Rounds to nearest integer.
 */
export function formatHours(hours: number | null | undefined, locale: Locale): string {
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
 * Calendar date type: a day on the calendar as 'YYYY-MM-DD'.
 * This is imported here to avoid circular dependencies with calendar-date.ts.
 */
export type CalendarDate = string

/**
 * Text shown for a calendar date using the locale's format and month names.
 * The month is always in letters, in the locale's order, and the year follows
 * the rule from gui/design.md: shown when the date is not in the current year,
 * or when it is more than 120 days ahead across New Year. Calendar dates are
 * timezone-safe: they are always interpreted at UTC midnight. '' when there
 * is none.
 * 
 * This is the locale-aware version for slice 2A of issue #389.
 * 
 * @param date - The calendar date as 'YYYY-MM-DD'
 * @param now - The reference date for determining the current year (defaults to now)
 * @param locale - The locale to use for formatting (defaults to English/US if not provided)
 * @returns The formatted date string
 */
export function formatCalendarDate(
  date: CalendarDate | null | undefined,
  now: Date = new Date(),
  locale?: Locale,
): string {
  // Default to English/US if no locale provided
  const effectiveLocale: Locale = locale ?? { language: 'en', region: 'US' }
  if (date == null || !isValidCalendarDate(date)) return ''
  
  // Convert calendar date to Date at UTC midnight for timezone safety
  const utcDate = new Date(date + 'T00:00:00Z')
  
  // Get the effective locale string for date formatting
  const effectiveLocaleString = dateLocale(effectiveLocale)
  
  // Get the year from the calendar date (UTC to ensure timezone safety)
  const dateYear = utcDate.getUTCFullYear()
  const nowYear = now.getFullYear()
  
  // Check if the date is in the current calendar year
  if (dateYear === nowYear) {
    // Same year - don't show year
    const formatter = new Intl.DateTimeFormat(effectiveLocaleString, {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    })
    return formatter.format(utcDate)
  }
  
  // Different year - check the 120-day rule
  // Count whole days from the local today (using UTC to avoid timezone shifts)
  const nowAtMidnight = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  const dateAtMidnight = Date.UTC(dateYear, utcDate.getUTCMonth(), utcDate.getUTCDate())
  const gap = Math.round((dateAtMidnight - nowAtMidnight) / (24 * 60 * 60 * 1000))
  
  if (gap > 0 && gap <= 120) {
    // Date is within the next 120 days across New Year - don't show year
    const formatter = new Intl.DateTimeFormat(effectiveLocaleString, {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    })
    return formatter.format(utcDate)
  }
  
  // Show year
  const formatter = new Intl.DateTimeFormat(effectiveLocaleString, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
  return formatter.format(utcDate)
}

/**
 * Check if a string is a valid calendar date in 'YYYY-MM-DD' format.
 */
function isValidCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(value + 'T00:00:00Z')
  return !isNaN(d.getTime()) && formatCalendarDateAsString(d) === value
}

/**
 * Format a Date at UTC midnight as 'YYYY-MM-DD'.
 */
function formatCalendarDateAsString(d: Date): string {
  return d.toISOString().substring(0, 10)
}
