import { StrictMode, useState, useEffect, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import { i18n } from '@lingui/core'
import type { Messages } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { routeToPage } from '@/page'
import { getStoredTheme, applyTheme } from '@/theme'
import { 
  getFirstPaintLocale, 
  setStoredLanguage, 
  setStoredRegion,
  LANGUAGE_REGION, 
  accountDiffersFromBrowser,
  copyAccountToBrowser,
  prepareAccountLanguageChange,
  getEffectiveLocale,
  type Language,
  type Region,
  type AccountLocale,
  type DetectedLocale,
} from '@/lib/locale'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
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

/**
 * Public pages that do not require authentication.
 * These pages should not trigger a session request to avoid 401 errors.
 */
const PUBLIC_PATHNAMES = new Set(['/sign-in', '/set-password', '/invite'])

/**
 * Slice 3 of #390: Activate account locale after first paint.
 * 
 * This function:
 * - Checks if account locale differs from browser saved choice
 * - If it differs, copies account to browser and activates the new locale
 * - The switch happens at most once per page load, after initial render
 * - Only called for authenticated pages (not public pages)
 */
async function activateAccountLocaleAfterPaint(): Promise<void> {
  // Get the pathname to check if it's a public page
  const pathname = new URL(window.location.href).pathname
  
  // Skip for public pages to avoid 401 errors
  if (PUBLIC_PATHNAMES.has(pathname)) {
    return
  }
  
  // Try to fetch the session to get account locale
  try {
    const accountsApi = new AccountsApi(apiConfig)
    const session = await accountsApi.getSession()
    
    // Extract account locale from session (null when not chosen)
    if (session.account) {
      const accountLocale: AccountLocale = {
        language: session.account.language as Language | null ?? null,
        region: session.account.region as Region | null ?? null,
      }
      
      // Check if account locale differs from browser
      if (accountDiffersFromBrowser(accountLocale)) {
        // Copy account choices to browser storage
        copyAccountToBrowser(accountLocale)
        
        // Prepare the new locale (updates html lang and returns locale)
        const newLocale = prepareAccountLanguageChange(accountLocale)
        
        // Load and activate the new locale
        const language = newLocale.language
        i18n.loadAndActivate({
          locale: newLocale.bcp47,
          messages: MESSAGES[language],
        })
        
        // Force re-render with new locale
        if (changeLanguageGlobal) {
          changeLanguageGlobal(language)
        }
      }
    }
  } catch {
    // Not signed in or session cannot be read - keep first paint locale
  }
}

// Initialize Lingui i18n and render the app
async function main(): Promise<void> {
  // Get the locale for first paint (browser saved choice only)
  const firstPaintLocale = getFirstPaintLocale()

  // Load and activate the initial locale with its messages
  const initialMessages = MESSAGES[firstPaintLocale.language]
  i18n.loadAndActivate({
    locale: firstPaintLocale.bcp47,
    messages: initialMessages,
  })

  // Set the html lang attribute from the first paint
  document.documentElement.lang = firstPaintLocale.language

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

  // Start account locale activation in background - does NOT block first paint
  // This implements #390: first paint with browser locale, at most one switch later
  activateAccountLocaleAfterPaint().catch(err => {
    console.error('Failed to activate account locale:', err)
  })

  applyTheme(getStoredTheme())
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getStoredTheme() === 'auto') applyTheme('auto')
  })
}

main().catch(err => {
  console.error('Failed to initialize app:', err)
})
