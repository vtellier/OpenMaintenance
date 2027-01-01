import { i18n } from '@lingui/core'
import type { Messages } from '@lingui/core'
import type { DetectedLocale, Language } from '@/lib/locale'
import { messages as enMessages } from '@/locales/en/messages'
import { messages as frMessages } from '@/locales/fr/messages'
import { messages as esMessages } from '@/locales/es/messages'

const MESSAGES: Record<Language, Messages> = {
  en: enMessages,
  fr: frMessages,
  es: esMessages,
}

export function activateLocale(locale: DetectedLocale): void {
  document.documentElement.lang = locale.language
  i18n.loadAndActivate({ locale: locale.bcp47, messages: MESSAGES[locale.language] })
}
