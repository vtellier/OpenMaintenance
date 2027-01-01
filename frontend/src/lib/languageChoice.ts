import { i18n } from '@lingui/core'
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

export function chooseLanguage(language: Language | null): DetectedLocale {
  setStoredLanguage(language)
  return getEffectiveLocale(null)
}
