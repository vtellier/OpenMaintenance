import { StrictMode, useState, useEffect, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import { i18n } from '@lingui/core'
import type { Messages } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { routeToPage } from '@/page'
import { getStoredTheme, applyTheme } from '@/theme'
import { detectLocale, setStoredLanguage, LANGUAGE_REGION, type Language } from '@/lib/locale'
import { messages as enMessages } from '@/locales/en/messages'
import { messages as frMessages } from '@/locales/fr/messages'
import { messages as esMessages } from '@/locales/es/messages'
import '@/style.css'

// Messages for each supported language
const MESSAGES: Record<Language, Messages> = {
  en: enMessages,
  fr: frMessages,
  es: esMessages,
}

// Global reference to the changeLanguage function (for testing)
let changeLanguageGlobal: ((language: Language) => void) | null = null

/**
 * Change the language without reload.
 * This function is exported for use by components that need to trigger language changes.
 */
export function changeLanguage(language: Language): void {
  if (changeLanguageGlobal) {
    changeLanguageGlobal(language)
  } else {
    console.warn('changeLanguage called before app initialization')
  }
}

// Initialize Lingui i18n and render the app
async function main(): Promise<void> {
  // Detect initial locale
  const detectedLocale = detectLocale()

  // Load and activate the initial locale with its messages
  const initialMessages = MESSAGES[detectedLocale.language]
  i18n.loadAndActivate({
    locale: detectedLocale.bcp47,
    messages: initialMessages,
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

  // Create the app with locale state for live language switching
  function AppWithLocale() {
    const [localeKey, setLocaleKey] = useState(0)

    // Function to change language without reload
    const changeLanguageFn = useCallback((language: Language) => {
      // Update storage
      setStoredLanguage(language)
      
      // Update html lang attribute
      document.documentElement.lang = language
      
      // Use default region for the language
      const region = LANGUAGE_REGION[language]
      
      // Load and activate the new locale
      i18n.loadAndActivate({
        locale: `${language}-${region}`,
        messages: MESSAGES[language],
      })
      
      // Force re-render by changing the key
      setLocaleKey(prev => prev + 1)
    }, [])

    // Set global reference for the changeLanguage function
    useEffect(() => {
      changeLanguageGlobal = changeLanguageFn
      return () => {
        changeLanguageGlobal = null
      }
    }, [changeLanguageFn])

    return (
      <StrictMode>
        <I18nProvider i18n={i18n} key={localeKey}>
          {page.view}
        </I18nProvider>
      </StrictMode>
    )
  }

  createRoot(document.getElementById('app')!).render(<AppWithLocale />)

  applyTheme(getStoredTheme())
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getStoredTheme() === 'auto') applyTheme('auto')
  })
}

main().catch(err => {
  console.error('Failed to initialize app:', err)
})
