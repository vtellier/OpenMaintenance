import { useEffect, useState } from 'react'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { accountLine, accountViewOf, passwordChangedMessage, passwordChangedNotice, signOut } from '@/lib/passwordForm'
import type { AccountView } from '@/lib/passwordForm'

const accountsApi = new AccountsApi(apiConfig)

/**
 * Settings → Account (doc/gui/settings.md): who is signed in, with Change
 * password and Sign out, or the note an open instance shows.
 */
export function AccountSection() {
  // Null until the session has loaded: the section shows only its title.
  const [view, setView] = useState<AccountView | null>(null)
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [changed] = useState(() => passwordChangedNotice(window.location.search))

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
        // section shows only its title.
      }
    }
    load()
    return () => controller.abort()
  }, [])

  // The notice is for this visit only: a reload does not repeat it.
  useEffect(() => {
    if (changed) window.history.replaceState(null, '', window.location.pathname)
  }, [changed])

  async function onSignOut() {
    if (signingOut) return
    setSigningOut(true)
    setError(null)
    const failure = await signOut(accountsApi)
    if (failure === null) {
      window.location.href = '/sign-in'
      return
    }
    setError(failure)
    setSigningOut(false)
  }

  const line = view?.kind === 'signed-in' ? accountLine(view) : null

  return (
    <section className="settings-section">
      <h2 className="settings-section__title">Account</h2>
      {changed && <div className="flash flash--success" role="status">{passwordChangedMessage}</div>}
      {line && (
        <>
          <p className="settings-about__line">Signed in as <strong>{line.username}</strong>{line.role}</p>
          <div className="account-actions">
            <a href="/settings/password" className="btn btn--small">Change password</a>
            <button type="button" className="btn btn--small" onClick={onSignOut} disabled={signingOut}>Sign out</button>
          </div>
          {error && <div className="flash flash--error" role="alert">{error}</div>}
        </>
      )}
      {view?.kind === 'open' && (
        <p className="settings-about__line">
          Anyone who can reach this app can use it. To require sign-in, create an account on the server: <code>openmaintenance account add &lt;name&gt; --admin</code>.
        </p>
      )}
    </section>
  )
}
