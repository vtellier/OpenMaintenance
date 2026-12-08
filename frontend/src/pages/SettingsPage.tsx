import { useEffect, useState } from 'react'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { AccountSection } from '@/components/AccountSection'
import { InstanceSection } from '@/components/InstanceSection'
import { SpacesSection } from '@/components/SpacesSection'
import { UpdateCheck } from '@/components/UpdateCheck'
import { instanceAccess } from '@/lib/instance'
import { accountViewOf } from '@/lib/passwordForm'
import type { AccountView } from '@/lib/passwordForm'
import { showSpacesSection } from '@/lib/spaces'
import { applyTheme, getStoredTheme, setStoredTheme } from '@/theme'
import type { Theme } from '@/theme'

const accountsApi = new AccountsApi(apiConfig)

const themeOptions: { value: Theme, label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

/** Settings: Spaces, Account, the theme, the Instance section and About (doc/gui/settings.md). */
export function SettingsPage() {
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
      <h1>Settings</h1>

      {showSpacesSection(view) && <SpacesSection />}

      <AccountSection view={view} />

      <section className="settings-section">
        <h2 className="settings-section__title">Appearance</h2>
        <fieldset className="theme-picker">
          <legend className="settings-field__label">Theme</legend>
          {themeOptions.map(o => (
            <label key={o.value} className={'theme-option' + (theme === o.value ? ' active' : '')}>
              <input type="radio" name="theme" value={o.value} checked={theme === o.value} onChange={() => chooseTheme(o.value)} /> {o.label}
            </label>
          ))}
        </fieldset>
      </section>

      {access.instance && <InstanceSection access={access} me={view?.kind === 'signed-in' ? view.username : null} />}

      <section className="settings-section">
        <h2 className="settings-section__title">About</h2>
        <p className="settings-about__line">OpenMaintenance {__APP_VERSION__}</p>
        {access.updates && <UpdateCheck />}
        <p className="settings-about__line"><a href="https://github.com/vtellier/OpenMaintenance">github.com/vtellier/OpenMaintenance</a></p>
        <p className="settings-about__line">MIT License</p>
      </section>
    </section>
  )
}
