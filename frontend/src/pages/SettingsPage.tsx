import { useEffect, useState } from 'react'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { AccountSection } from '@/components/AccountSection'
import { InstanceSection } from '@/components/InstanceSection'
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

const themeOptions: { value: Theme, label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

interface SettingsPageProps {
  /** The space Home opens, for Show the tour; null when there is none to open. */
  slug: string | null
}

/** Settings: Spaces, Account, the theme, Show the tour, the Instance section and About (doc/gui/settings.md). */
export function SettingsPage({ slug }: SettingsPageProps) {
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
        <h2 className="settings-section__title">Appearance</h2>
        <div className="form-field">
          <span className="form-field__label" id="theme-label">Theme</span>
          <div className="seg" role="group" aria-labelledby="theme-label">
            {themeOptions.map(o => (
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
            <a className="button button--secondary" href={spacePath(slug) + '?tour=1'}>Show the tour</a>
          </p>
        )}
      </section>

      {access.instance && <InstanceSection access={access} me={view?.kind === 'signed-in' ? view.username : null} />}

      <section className="settings-section">
        <h2 className="settings-section__title">About</h2>
        <p className="settings-about__line">OpenMaintenance {__APP_VERSION__}</p>
        {access.updates && <UpdateCheck />}
        <p className="settings-about__line"><a href="https://github.com/vtellier/OpenMaintenance">github.com/vtellier/OpenMaintenance</a></p>
        <p className="settings-about__line">MIT License</p>
        <p className="settings-about__line"><a href="/licenses.txt">Third-party licenses</a></p>
      </section>
    </section>
  )
}
