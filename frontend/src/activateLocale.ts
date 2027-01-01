import { i18n } from '@lingui/core'
import type { Messages } from '@lingui/core'
import type { DetectedLocale, Language } from '@/lib/locale'

const CATALOGS: Record<Language, () => Promise<{ messages: Messages }>> = {
  en: () => import('@/locales/en/messages'),
  fr: () => import('@/locales/fr/messages'),
  es: () => import('@/locales/es/messages'),
}

let latest = 0

export async function activateLocale(locale: DetectedLocale): Promise<void> {
  const call = ++latest
  const { messages } = await CATALOGS[locale.language]()
  if (call !== latest) return
  document.documentElement.lang = locale.language
  i18n.loadAndActivate({ locale: locale.bcp47, messages })
}
