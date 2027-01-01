import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'
import { AccountsApi, InvitesApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { AuthPage } from '@/components/AuthPage'
import { PasswordField } from '@/components/PasswordField'
import {
  acceptInvite, alreadyMemberMessage, inviteExpiredMessage, inviteLead, joinInvite, lookupInvite, signedInUsername, signInAndJoin, usernameHint, verifyAndJoin,
} from '@/lib/inviteForm'
import type { InviteForm, InviteLookupResult, JoinResult } from '@/lib/inviteForm'
import { passwordHint, signOut, tokenOfHash } from '@/lib/passwordForm'
import { codeStepExpiredMessage } from '@/lib/signIn'
import { spacePath } from '@/lib/spaceAddress'

const invitesApi = new InvitesApi(apiConfig)
const accountsApi = new AccountsApi(apiConfig)

/** The lead above the form: the instance for the admin's invite, the space (in bold) for an invite into a space. */
function InviteLead({ spaceName }: { spaceName: string | null }) {
  const { before, name, after } = inviteLead(spaceName)
  return <p className="auth-card__lead">{before}{name !== null && <strong>{name}</strong>}{after}</p>
}

/** Invite: join the instance, or a space, through a link (doc/gui/sign-in.md, "Invite page"). */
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
  // An invite into a space, for an account the person already has: the sign-in fields instead of the new account's.
  const [haveAccount, setHaveAccount] = useState(false)
  // The sign-in's code step, when that account has a second factor.
  const [askingCode, setAskingCode] = useState(false)
  const [code, setCode] = useState('')
  // The address of the space, once the join answered that the account is in it already.
  const [alreadyIn, setAlreadyIn] = useState<string | null>(null)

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
    if (failure === null) {
      setSignedInAs(null)
      setError(null)
    } else setError(failure)
  }

  /** Acts on the join's answer: the space's Dashboard, or what the page says. */
  function onJoinResult(result: JoinResult) {
    if (result.kind === 'joined') {
      window.location.href = spacePath(result.slug)
      return
    }
    if (result.kind === 'already-member') setAlreadyIn(result.slug)
    else if (result.kind === 'expired') setInvite({ kind: 'expired' })
    else setError(result.message)
    setSaving(false)
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (saving || token === null) return
    setSaving(true)
    setUsernameError(null)
    setError(null)
    if (haveAccount) {
      const result = await signInAndJoin(token, { username: form.username, password: form.password }, accountsApi, invitesApi)
      if (result.kind === 'sign-in-failed') {
        setError(result.message)
        if (result.clearPassword) setForm(f => ({ ...f, password: '' }))
        setSaving(false)
        return
      }
      if (result.kind === 'code') {
        // The account asks a code; the join waits for it (doc/gui/sign-in.md).
        setCode('')
        setAskingCode(true)
        setSaving(false)
        return
      }
      // Signed in, whatever the join says: the account stays signed in.
      if (result.kind === 'failed' || result.kind === 'already-member') setSignedInAs(await signedInUsername(accountsApi))
      onJoinResult(result)
      return
    }
    const result = await acceptInvite(token, form, invitesApi)
    if (result.kind === 'created') {
      // For an invite into a space, `/` opens the new account's one space.
      window.location.href = '/'
      return
    }
    if (result.kind === 'expired') setInvite({ kind: 'expired' })
    else if (result.field === 'username') setUsernameError(result.message)
    else setError(result.message)
    setSaving(false)
  }

  async function onJoin() {
    if (saving || token === null) return
    setSaving(true)
    setError(null)
    onJoinResult(await joinInvite(token, invitesApi))
  }

  /** The code step's Verify: the code, then the join the sign-in promised. */
  async function onVerify(e: FormEvent) {
    e.preventDefault()
    if (saving || token === null || code === '') return
    setSaving(true)
    setError(null)
    const result = await verifyAndJoin(token, code, accountsApi, invitesApi)
    if (result.kind === 'code-failed') {
      setError(result.message)
      if (result.clearCode) setCode('')
      setSaving(false)
      return
    }
    if (result.kind === 'restart') {
      // The pending session is gone: the credentials form starts again.
      setAskingCode(false)
      setForm(f => ({ ...f, password: '' }))
      setError(codeStepExpiredMessage())
      setSaving(false)
      return
    }
    setSignedInAs(await signedInUsername(accountsApi))
    onJoinResult(result)
  }

  if (invite === null) return <AuthPage><p className="page__empty"><Trans>Loading...</Trans></p></AuthPage>
  if (invite.kind === 'expired') return <AuthPage><div className="flash flash--error" role="alert">{inviteExpiredMessage()}</div></AuthPage>
  if (invite.kind === 'failed') return <AuthPage><div className="flash flash--error" role="alert">{invite.message}</div></AuthPage>

  const { spaceName } = invite

  if (spaceName !== null && alreadyIn !== null) {
    return (
      <AuthPage>
        <p className="auth-card__lead">{alreadyMemberMessage(spaceName)}</p>
        <a className="button button--main auth-card__submit" href={spacePath(alreadyIn)}><Trans>Open {spaceName}</Trans></a>
      </AuthPage>
    )
  }

  if (signedInAs !== null) {
    if (spaceName === null) {
      return (
        <AuthPage>
          <p className="auth-card__lead"><Trans>You are signed in as <strong>{signedInAs}</strong>. Sign out to use this invite.</Trans></p>
          <button type="button" className="button button--main auth-card__submit" onClick={onSignOut}><Trans>Sign out</Trans></button>
          {error && <div className="flash flash--error" role="alert">{error}</div>}
        </AuthPage>
      )
    }
    return (
      <AuthPage>
        <InviteLead spaceName={spaceName} />
        <p className="auth-card__lead"><Trans>You are signed in as <strong>{signedInAs}</strong>.</Trans></p>
        <button type="button" className="button button--main auth-card__submit" onClick={onJoin} disabled={saving}>
          {saving ? <Trans>Joining...</Trans> : <Trans>Join {spaceName}</Trans>}
        </button>
        <button type="button" className="button button--secondary auth-card__submit" onClick={onSignOut} disabled={saving}><Trans>Not you? Sign out</Trans></button>
        {error && <div className="flash flash--error" role="alert">{error}</div>}
      </AuthPage>
    )
  }

  if (haveAccount && spaceName !== null && askingCode) {
    // The code step, in place of the fields (doc/gui/sign-in.md, "Code step").
    return (
      <AuthPage>
        <form onSubmit={onVerify}>
          <InviteLead spaceName={spaceName} />
          <p className="auth-card__lead"><Trans>Enter the 6-digit code from your authenticator app.</Trans></p>
          <div className="form-field">
            <label className="form-field__label" htmlFor="invite-code"><Trans>Code</Trans></label>
            <input
              id="invite-code"
              type="text"
              value={code}
              onChange={e => setCode(e.target.value)}
              autoComplete="one-time-code"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
            />
          </div>
          {error && <div className="flash flash--error" role="alert">{error}</div>}
          <button type="submit" className="button button--main auth-card__submit" disabled={saving || code === ''}>
            {saving ? <Trans>Checking…</Trans> : <Trans>Verify</Trans>}
          </button>
        </form>
        <p className="auth-card__note"><Trans>Lost your phone? Enter one of your recovery codes instead. If you have none left, ask the person who runs this OpenMaintenance.</Trans></p>
        <button type="button" className="link-button" onClick={() => { setAskingCode(false); setError(null) }}><Trans>Back to the password</Trans></button>
      </AuthPage>
    )
  }

  if (haveAccount && spaceName !== null) {
    return (
      <AuthPage>
        <form onSubmit={onSubmit}>
          <InviteLead spaceName={spaceName} />
          <div className="form-field">
            <label className="form-field__label" htmlFor="invite-username"><Trans>Username</Trans></label>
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
          </div>
          <PasswordField label={i18n._('Password')} value={form.password} onChange={value => setForm(f => ({ ...f, password: value }))} autoComplete="current-password" reveal />
          {error && <div className="flash flash--error" role="alert">{error}</div>}
          <button type="submit" className="button button--main auth-card__submit" disabled={saving}>
            {saving ? <Trans>Signing in...</Trans> : <Trans>Sign in and join</Trans>}
          </button>
        </form>
        <button type="button" className="link-button" onClick={() => { setHaveAccount(false); setError(null) }}><Trans>Create an account instead</Trans></button>
      </AuthPage>
    )
  }

  return (
    <AuthPage>
      <form onSubmit={onSubmit}>
        <InviteLead spaceName={spaceName} />
        <div className="form-field">
          <label className="form-field__label" htmlFor="invite-username"><Trans>Username</Trans></label>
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
            : <p className="form-field__hint">{usernameHint()}</p>}
        </div>
        <PasswordField label={i18n._('Password')} value={form.password} onChange={value => setForm(f => ({ ...f, password: value }))} autoComplete="new-password" reveal />
        <PasswordField label={i18n._('Repeat')} value={form.repeat} onChange={value => setForm(f => ({ ...f, repeat: value }))} autoComplete="new-password" hint={passwordHint()} />
        {error && <div className="flash flash--error" role="alert">{error}</div>}
        <button type="submit" className="button button--main auth-card__submit" disabled={saving}>
          {saving ? <Trans>Creating...</Trans> : <Trans>Create account</Trans>}
        </button>
      </form>
      {spaceName !== null && (
        <button type="button" className="link-button" onClick={() => { setHaveAccount(true); setError(null); setUsernameError(null) }}>
          <Trans>I already have an account</Trans>
        </button>
      )}
    </AuthPage>
  )
}
