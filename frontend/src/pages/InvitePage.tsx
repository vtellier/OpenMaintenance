import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { AccountsApi, InvitesApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { AuthPage } from '@/components/AuthPage'
import { PasswordField } from '@/components/PasswordField'
import { acceptInvite, inviteExpiredMessage, lookupInvite, signedInUsername, usernameHint } from '@/lib/inviteForm'
import type { InviteForm, InviteLookupResult } from '@/lib/inviteForm'
import { passwordHint, signOut, tokenOfHash } from '@/lib/passwordForm'

const invitesApi = new InvitesApi(apiConfig)
const accountsApi = new AccountsApi(apiConfig)

/** Invite: join the instance through a link from an admin (doc/gui/sign-in.md, "Invite page"). */
export function InvitePage() {
  // The token sits after `#`, so it never reaches a request line or a log.
  const [token] = useState(() => tokenOfHash(window.location.hash))
  const [invite, setInvite] = useState<InviteLookupResult | null>(token === null ? { kind: 'expired' } : null)
  // The account this browser is signed in as, once known; null when none.
  const [signedInAs, setSignedInAs] = useState<string | null>(null)
  const [form, setForm] = useState<InviteForm>({ username: '', password: '', repeat: '' })
  const [saving, setSaving] = useState(false)
  const [usernameError, setUsernameError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (token === null) return
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const found = await lookupInvite(token!, invitesApi, signal)
      if (signal.aborted) return
      // Whether this browser is signed in only matters for a valid invite.
      const username = found.kind === 'ready' ? await signedInUsername(accountsApi, signal) : null
      if (signal.aborted) return
      setSignedInAs(username)
      setInvite(found)
    }
    load()
    return () => controller.abort()
  }, [token])

  async function onSignOut() {
    const failure = await signOut(accountsApi)
    if (failure === null) setSignedInAs(null)
    else setError(failure)
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (saving || token === null) return
    setSaving(true)
    setUsernameError(null)
    setError(null)
    const result = await acceptInvite(token, form, invitesApi)
    if (result.kind === 'created') {
      window.location.href = '/'
      return
    }
    if (result.kind === 'expired') setInvite({ kind: 'expired' })
    else if (result.field === 'username') setUsernameError(result.message)
    else setError(result.message)
    setSaving(false)
  }

  if (invite === null) return <AuthPage><p className="page__empty">Loading...</p></AuthPage>
  if (invite.kind === 'expired') return <AuthPage><div className="flash flash--error" role="alert">{inviteExpiredMessage}</div></AuthPage>
  if (invite.kind === 'failed') return <AuthPage><div className="flash flash--error" role="alert">{invite.message}</div></AuthPage>

  if (signedInAs !== null) {
    return (
      <AuthPage>
        <p className="auth-card__lead">You are signed in as <strong>{signedInAs}</strong>. Sign out to use this invite.</p>
        <button type="button" className="btn btn--accent auth-card__submit" onClick={onSignOut}>Sign out</button>
        {error && <div className="flash flash--error" role="alert">{error}</div>}
      </AuthPage>
    )
  }

  return (
    <AuthPage>
      <form onSubmit={onSubmit}>
        <p className="auth-card__lead">You are invited to this OpenMaintenance.</p>
        <div className="form-field">
          <label className="form-field__label" htmlFor="invite-username">Username</label>
          <input
            id="invite-username"
            type="text"
            value={form.username}
            onChange={e => setForm(f => ({ ...f, username: e.target.value }))}
            autoComplete="username"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
          />
          {usernameError
            ? <p className="form-field__error" role="alert">{usernameError}</p>
            : <p className="form-field__hint">{usernameHint}</p>}
        </div>
        <PasswordField label="Password" value={form.password} onChange={value => setForm(f => ({ ...f, password: value }))} autoComplete="new-password" reveal />
        <PasswordField label="Repeat" value={form.repeat} onChange={value => setForm(f => ({ ...f, repeat: value }))} autoComplete="new-password" hint={passwordHint} />
        {error && <div className="flash flash--error" role="alert">{error}</div>}
        <button type="submit" className="btn btn--accent auth-card__submit" disabled={saving}>
          {saving ? 'Creating...' : 'Create account'}
        </button>
      </form>
    </AuthPage>
  )
}
