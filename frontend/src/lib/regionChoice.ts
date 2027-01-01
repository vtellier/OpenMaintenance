import { i18n } from '@lingui/core'
import { saveAccountChoice, type AccountLanguageSaver } from '@/lib/languageChoice'
import type { AccountView } from '@/lib/passwordForm'
import {
  LANGUAGE_REGION,
  activeLocale,
  detectBrowserRegion,
  formatDate,
  formatHours,
  getEffectiveLocale,
  setStoredRegion,
  type DetectedLocale,
  type Locale,
  type Region,
} from '@/lib/locale'
import { REGION_CODES } from '@/lib/regions'

export function regionOptions(locale: Locale = activeLocale()): { value: Region | '', label: string }[] {
  const names = new Intl.DisplayNames([locale.language], { type: 'region' })
  const nameOf = (region: Region) => names.of(region) ?? region
  const collator = new Intl.Collator(locale.language)
  const automatic = nameOf(detectBrowserRegion() ?? LANGUAGE_REGION[locale.language])
  return [
    { value: '', label: i18n._('Automatic ({region})', { region: automatic }) },
    ...REGION_CODES
      .map(region => ({ value: region, label: nameOf(region) }))
      .sort((a, b) => collator.compare(a.label, b.label)),
  ]
}

const EXAMPLE_DATE = new Date('2027-04-24T00:00:00Z')
const EXAMPLE_HOURS = 12500

export function formatsExample(locale: Locale = activeLocale()): string {
  return `${formatDate(EXAMPLE_DATE, locale)} · ${formatHours(EXAMPLE_HOURS, locale)}`
}

let chosenHere = false

export function regionChosenHere(): boolean {
  return chosenHere
}

export function chooseRegion(region: Region | null): DetectedLocale {
  chosenHere = true
  setStoredRegion(region)
  return getEffectiveLocale(null)
}

export function saveAccountRegion(region: Region | null, view: AccountView | null, api: AccountLanguageSaver): Promise<boolean> {
  return saveAccountChoice({ region }, view, api)
}
