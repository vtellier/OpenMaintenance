import { useEffect, useState } from 'react'
import { Trans } from '@lingui/react/macro'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { passwordChangedMessage, passwordChangedNotice, signOut } from '@/lib/passwordForm'
import { secondFactorLine, secondFactorOffNotice, turnedOffMessage } from '@/lib/secondFactor'
import type { AccountView } from '@/lib/passwordForm'

const accountsApi = new AccountsApi(apiConfig)

const accountAddCommand = 'openmaintenance account add <name> --admin'

/**
 * Settings → Account (doc/gui/settings.md): who is signed in, with Change
 * password and Sign out, or the note an open instance shows. `view` is the
 * session the page loaded, null until it has: the section shows only its title.
 */
export function AccountSection({ view }: { view: AccountView | null }) {
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [changed] = useState(() => passwordChangedNotice(window.location.search))
  const [turnedOff] = useState(() => secondFactorOffNotice(window.location.search))

  // The notices are for this visit only: a reload does not repeat them.
  useEffect(() => {
    if (changed || turnedOff) window.history.replaceState(null, '', window.location.pathname)
  }, [changed, turnedOff])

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

  const signedIn = view?.kind === 'signed-in' ? view : null
  const factor = view?.kind === 'signed-in' ? secondFactorLine(view) : null

  return (
    <section className="settings-section">
      <h2 className="settings-section__title"><Trans>Account</Trans></h2>
      {changed && <div className="flash flash--success" role="status">{passwordChangedMessage()}</div>}
      {turnedOff && <div className="flash flash--success" role="status">{turnedOffMessage()}</div>}
      {signedIn && (
        <>
          <p className="settings-about__line">
            {signedIn.admin
              ? <Trans>Signed in as <strong>{signedIn.username}</strong> · admin</Trans>
              : <Trans>Signed in as <strong>{signedIn.username}</strong></Trans>}
          </p>
          {factor && (
            <p className="settings-about__line">
              <Trans>Second factor: <span className={factor.warning ? 'second-factor-warning' : undefined}>{factor.text}</span></Trans>
            </p>
          )}
          <div className="account-actions">
            <a href="/settings/password" className="button button--secondary"><Trans>Change password</Trans></a>
            {factor && <a href="/settings/second-factor" className="button button--secondary">{signedIn.secondFactor ? <Trans>Recovery codes</Trans> : <Trans>Turn on second factor</Trans>}</a>}
            <a href="/settings/agents" className="button button--secondary"><Trans>AI agents</Trans></a>
            <button type="button" className="button button--secondary" onClick={onSignOut} disabled={signingOut}><Trans>Sign out</Trans></button>
          </div>
          {error && <div className="flash flash--error" role="alert">{error}</div>}
        </>
      )}
      {view?.kind === 'open' && (
        <>
          <p className="settings-about__line">
            <Trans>Anyone who can reach this app can use it. To require sign-in, create an account on the server: <code>{accountAddCommand}</code>.</Trans>
          </p>
          <p className="settings-about__line"><Trans>AI agents, such as Claude or Mistral, need an account to connect.</Trans></p>
        </>
      )}
    </section>
  )
}
