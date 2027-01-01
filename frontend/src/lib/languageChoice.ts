import { i18n } from '@lingui/core'
import type { SessionInfo } from '@generated/api/models/SessionInfo'
import type { SetAccountLocaleRequest } from '@generated/api/models/SetAccountLocaleRequest'
import type { AccountView } from '@/lib/passwordForm'
import {
  SUPPORTED_LANGUAGES,
  detectBrowserLanguage,
  getEffectiveLocale,
  setStoredLanguage,
  type DetectedLocale,
  type Language,
} from '@/lib/locale'

const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  fr: 'Français',
  es: 'Español',
}

export function languageOptions(): { value: Language | '', label: string }[] {
  const automatic = LANGUAGE_NAMES[detectBrowserLanguage() ?? 'en']
  return [
    { value: '', label: i18n._('Automatic ({language})', { language: automatic }) },
    ...SUPPORTED_LANGUAGES.map(language => ({ value: language, label: LANGUAGE_NAMES[language] })),
  ]
}

let chosenHere = false

export function languageChosenHere(): boolean {
  return chosenHere
}

export function chooseLanguage(language: Language | null): DetectedLocale {
  chosenHere = true
  setStoredLanguage(language)
  return getEffectiveLocale(null)
}

export interface AccountLanguageSaver {
  getSession(): Promise<SessionInfo>
  setAccountLocale(req: { setAccountLocaleRequest: SetAccountLocaleRequest }): Promise<unknown>
}

export async function saveAccountChoice(choice: SetAccountLocaleRequest, view: AccountView | null, api: AccountLanguageSaver): Promise<boolean> {
  if (view?.kind === 'open') return true
  try {
    if (view === null && !(await api.getSession()).account) return true
    await api.setAccountLocale({ setAccountLocaleRequest: choice })
    return true
  } catch {
    return false
  }
}

export function saveAccountLanguage(language: Language | null, view: AccountView | null, api: AccountLanguageSaver): Promise<boolean> {
  return saveAccountChoice({ language }, view, api)
}
