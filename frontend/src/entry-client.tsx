import { StrictMode, useState, useEffect, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { routeToPage } from '@/page'
import { getStoredTheme, applyTheme } from '@/theme'
import { activateLocale } from '@/activateLocale'
import { languageChosenHere } from '@/lib/languageChoice'
import { regionChosenHere } from '@/lib/regionChoice'
import { 
  getFirstPaintLocale, 
  accountDiffersFromBrowser,
  copyAccountToBrowser,
  prepareAccountLanguageChange,
  type Language,
  type Region,
  type AccountLocale,
} from '@/lib/locale'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import '@/style.css'

let redrawApp: (() => void) | null = null

const PUBLIC_PATHNAMES = new Set(['/sign-in', '/set-password', '/invite'])

// Activate account locale after first paint (slice 3 of #390)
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
        language: languageChosenHere() ? null : session.account.language as Language | null ?? null,
        region: regionChosenHere() ? null : session.account.region as Region | null ?? null,
      }
      
      // Check if account locale differs from browser
      if (accountDiffersFromBrowser(accountLocale)) {
        // Copy account choices to browser storage
        copyAccountToBrowser(accountLocale)
        
        // Prepare the new locale (updates html lang and returns locale)
        const newLocale = prepareAccountLanguageChange(accountLocale)
        
        if (newLocale.bcp47 !== i18n.locale) {
          // Load and activate the new locale
          await activateLocale(newLocale)

          // Force re-render with new locale
          redrawApp?.()
        }
      }
    }
  } catch {
    // Not signed in or session cannot be read - keep first paint locale
  }
}

// Initialize Lingui i18n and render the app
async function main(): Promise<void> {
  // Get the locale for first paint (saved choice, else the browser's languages)
  const firstPaintLocale = getFirstPaintLocale()

  // Load and activate the initial locale, <html lang> included
  await activateLocale(firstPaintLocale)

  const page = await routeToPage(window.location.pathname)
  document.title = page.title
  // An address that moved (`/`, an old bookmark, an equipment in another space)
  // is replaced, so Back does not return to it.
  if (page.replaceUrl !== undefined) {
    window.history.replaceState(window.history.state, '', page.replaceUrl + window.location.search + window.location.hash)
  }

  i18n.on('change', () => {
    routeToPage(window.location.pathname).then(next => { document.title = next.title })
  })

  // Create the app with locale state for live language switching
  function AppWithLocale() {
    const [localeKey, setLocaleKey] = useState(0)

    const redraw = useCallback(() => setLocaleKey(prev => prev + 1), [])

    useEffect(() => {
      redrawApp = redraw
      return () => {
        redrawApp = null
      }
    }, [redraw])

    return (
      <StrictMode>
        <I18nProvider i18n={i18n} key={localeKey}>
          {page.view}
        </I18nProvider>
      </StrictMode>
    )
  }

  createRoot(document.getElementById('app')!).render(<AppWithLocale />)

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
