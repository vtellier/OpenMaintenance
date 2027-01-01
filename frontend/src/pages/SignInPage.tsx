import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { AuthPage } from '@/components/AuthPage'
import { PasswordField } from '@/components/PasswordField'
import { codeStepExpiredMessage, nextOf, prefilledUsername, signIn, verifySessionCode } from '@/lib/signIn'
import type { SignInRequest } from '@generated/api/models/SignInRequest'

const accountsApi = new AccountsApi(apiConfig)

/** Sign-in (doc/gui/sign-in.md, "Sign-in page" and "Code step"). */
export function SignInPage() {
  const [checking, setChecking] = useState(true)
  // A username the page was handed (the set-password page's Sign in), read
  // once; the person can change it.
  const [form, setForm] = useState<SignInRequest>(() => ({ username: prefilledUsername(window.location.search), password: '' }))
  // The code step, when the account has a second factor: the password was
  // right and the browser holds a pending session.
  const [askingCode, setAskingCode] = useState(false)
  const [code, setCode] = useState('')
  const [signingIn, setSigningIn] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Already signed in, or an open instance: nothing to sign in to. A 401
  // (not signed in) or no answer shows the form. A pending session answers
  // 401 too, so reloading the code step starts from the password.
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function check() {
      try {
        await accountsApi.getSession({ signal })
        if (signal.aborted) return
        window.location.replace(nextOf(window.location.search))
        return
      } catch {
        if (signal.aborted) return
      }
      setChecking(false)
    }
    check()
    return () => controller.abort()
  }, [])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (signingIn) return
    setSigningIn(true)
    setError(null)
    const result = await signIn(form, accountsApi)
    if (result.kind === 'signed-in') {
      window.location.href = nextOf(window.location.search)
      return
    }
    if (result.kind === 'code') {
      setCode('')
      setAskingCode(true)
      setSigningIn(false)
      return
    }
    setError(result.message)
    if (result.clearPassword) setForm(f => ({ ...f, password: '' }))
    setSigningIn(false)
  }

  async function onVerify(e: FormEvent) {
    e.preventDefault()
    if (signingIn || code === '') return
    setSigningIn(true)
    setError(null)
    const result = await verifySessionCode(code, accountsApi)
    if (result.kind === 'signed-in') {
      window.location.href = nextOf(window.location.search)
      return
    }
    if (result.kind === 'restart') {
      // The pending session is gone: back to the password, as a reload does.
      setAskingCode(false)
      setForm(f => ({ ...f, password: '' }))
      setError(codeStepExpiredMessage())
      setSigningIn(false)
      return
    }
    setError(result.message)
    if (result.clearCode) setCode('')
    setSigningIn(false)
  }

  if (checking) {
    return <AuthPage><p className="page__empty"><Trans>Loading...</Trans></p></AuthPage>
  }

  if (askingCode) {
    return (
      <AuthPage>
        <form onSubmit={onVerify}>
          <p className="auth-card__note"><Trans>Enter the 6-digit code from your authenticator app.</Trans></p>
          <div className="form-field">
            <label className="form-field__label" htmlFor="sign-in-code"><Trans>Code</Trans></label>
            <input
              id="sign-in-code"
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
          <button type="submit" className="button button--main auth-card__submit" disabled={signingIn || code === ''}>
            {signingIn ? <Trans>Checking…</Trans> : <Trans>Verify</Trans>}
          </button>
          {error && <div className="flash flash--error" role="alert">{error}</div>}
        </form>
        <p className="auth-card__note"><Trans>Lost your phone? Enter one of your recovery codes instead. If you have none left, ask the person who runs this OpenMaintenance.</Trans></p>
        <button type="button" className="button button--text" onClick={() => { setAskingCode(false); setError(null) }}><Trans>&larr; Back</Trans></button>
      </AuthPage>
    )
  }

  return (
    <AuthPage>
      <form onSubmit={onSubmit}>
        <div className="form-field">
          <label className="form-field__label" htmlFor="sign-in-username"><Trans>Username</Trans></label>
          <input
            id="sign-in-username"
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
        <button type="submit" className="button button--main auth-card__submit" disabled={signingIn}>
          {signingIn ? <Trans>Signing in…</Trans> : <Trans>Sign in</Trans>}
        </button>
        {error && <div className="flash flash--error" role="alert">{error}</div>}
      </form>
      <p className="auth-card__note"><Trans>Forgot your password? Ask the person who runs this OpenMaintenance.</Trans></p>
    </AuthPage>
  )
}
