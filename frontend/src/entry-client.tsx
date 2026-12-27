import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { routeToPage } from '@/page'
import { getStoredTheme, applyTheme } from '@/theme'
import { detectLocale } from '@/lib/locale'
import { messages as enMessages } from '@/locales/en/messages'
import { messages as frMessages } from '@/locales/fr/messages'
import { messages as esMessages } from '@/locales/es/messages'
import '@/style.css'

// Initialize Lingui i18n and render the app
async function main(): Promise<void> {
  // Detect locale
  const detectedLocale = detectLocale()

  // Load and activate the locale with its messages
  const messages = {
    en: enMessages,
    fr: frMessages,
    es: esMessages,
  }[detectedLocale.language]

  i18n.loadAndActivate({
    locale: detectedLocale.bcp47,
    messages,
  })

  // Set the html lang attribute from the first paint
  document.documentElement.lang = detectedLocale.language

  const page = await routeToPage(window.location.pathname)
  document.title = page.title
  // An address that moved (`/`, an old bookmark, an equipment in another space)
  // is replaced, so Back does not return to it.
  if (page.replaceUrl !== undefined) {
    window.history.replaceState(window.history.state, '', page.replaceUrl + window.location.search + window.location.hash)
  }
  createRoot(document.getElementById('app')!).render(
    <StrictMode>
      <I18nProvider i18n={i18n}>
        {page.view}
      </I18nProvider>
    </StrictMode>
  )

  applyTheme(getStoredTheme())
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getStoredTheme() === 'auto') applyTheme('auto')
  })
}

main().catch(err => {
  console.error('Failed to initialize app:', err)
})
