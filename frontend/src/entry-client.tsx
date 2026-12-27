import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { routeToPage } from '@/page'
import { getStoredTheme, applyTheme } from '@/theme'
import { detectLocale, getLocaleString } from '@/lib/locale'
import '@/style.css'

// Initialize Lingui i18n
// For slice 1: detect locale (written and tested, but app remains in English
// unless a choice is saved). Only the language in use is loaded.
const detectedLocale = detectLocale()
i18n._(detectedLocale.language) // Activate the detected language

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
