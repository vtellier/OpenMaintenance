import { useEffect, useState } from 'react'
import { i18n } from '@lingui/core'
import { useLingui } from '@lingui/react'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { AccountSection } from '@/components/AccountSection'
import { InstanceSection } from '@/components/InstanceSection'
import { LanguageSection } from '@/components/LanguageSection'
import { SpacesSection } from '@/components/SpacesSection'
import { UpdateCheck } from '@/components/UpdateCheck'
import { Trans } from '@lingui/react/macro'
import { instanceAccess } from '@/lib/instance'
import { accountViewOf } from '@/lib/passwordForm'
import type { AccountView } from '@/lib/passwordForm'
import { showSpacesSection } from '@/lib/spaces'
import { spacePath } from '@/lib/spaceAddress'
import { applyTheme, getStoredTheme, setStoredTheme } from '@/theme'
import type { Theme } from '@/theme'

const accountsApi = new AccountsApi(apiConfig)

function themeOptions(): { value: Theme, label: string }[] {
  return [
    { value: 'auto', label: i18n._('Auto') },
    { value: 'light', label: i18n._('Light') },
    { value: 'dark', label: i18n._('Dark') },
  ]
}

interface SettingsPageProps {
  /** The space Home opens, for Show the tour; null when there is none to open. */
  slug: string | null
}

/** Settings: Spaces, Account, the theme, Show the tour, Language and region, the Instance section and About (doc/gui/settings.md). */
export function SettingsPage({ slug }: SettingsPageProps) {
  const { i18n: { locale } } = useLingui()
  const [theme, setTheme] = useState<Theme>(getStoredTheme)
  // Null until the session has loaded: the sections it decides stay hidden.
  const [view, setView] = useState<AccountView | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      try {
        const loaded = accountViewOf(await accountsApi.getSession({ signal }))
        if (signal.aborted) return
        setView(loaded)
      } catch {
        // A 401 has sent the browser to the sign-in page; with no answer the
        // page shows neither the Instance section nor the update status.
      }
    }
    load()
    return () => controller.abort()
  }, [])

  const access = instanceAccess(view)

  function chooseTheme(next: Theme) {
    setTheme(next)
    setStoredTheme(next)
    applyTheme(next)
  }

  return (
    <section className="page">
      <h1><Trans id="Settings">Settings</Trans></h1>

      {showSpacesSection(view) && <SpacesSection />}

      <AccountSection view={view} />

      <section className="settings-section">
        <h2 className="settings-section__title"><Trans>Appearance</Trans></h2>
        <div className="form-field">
          <span className="form-field__label" id="theme-label"><Trans>Theme</Trans></span>
          <div className="seg" role="group" aria-labelledby="theme-label">
            {themeOptions().map(o => (
              <button
                key={o.value}
                type="button"
                aria-pressed={theme === o.value}
                onClick={() => chooseTheme(o.value)}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
        {/* Show the tour opens Home and plays it again (doc/gui/settings.md,
            "Appearance"); with no space to open, there is no Home to play it on. */}
        {slug !== null && (
          <p className="settings-section__tour">
            <a className="button button--secondary" href={spacePath(slug) + '?tour=1'}><Trans>Show the tour</Trans></a>
          </p>
        )}
      </section>

      <LanguageSection view={view} />

      {access.instance && <InstanceSection key={locale} access={access} me={view?.kind === 'signed-in' ? view.username : null} />}

      <section className="settings-section">
        <h2 className="settings-section__title"><Trans>About</Trans></h2>
        <p className="settings-about__line">OpenMaintenance {__APP_VERSION__}</p>
        {access.updates && <UpdateCheck key={locale} />}
        <p className="settings-about__line"><a href="https://github.com/vtellier/OpenMaintenance">github.com/vtellier/OpenMaintenance</a></p>
        <p className="settings-about__line"><Trans>MIT License</Trans></p>
        <p className="settings-about__line"><a href="/licenses.txt"><Trans>Third-party licenses</Trans></a></p>
      </section>
    </section>
  )
}
