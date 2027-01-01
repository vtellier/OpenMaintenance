import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { AuthPage } from '@/components/AuthPage'
import { PasswordField } from '@/components/PasswordField'
import { linkExpiredMessage, lookupLink, passwordHint, saveNewPassword, tokenOfHash } from '@/lib/passwordForm'
import type { LinkLookupResult, SetPasswordForm } from '@/lib/passwordForm'

const accountsApi = new AccountsApi(apiConfig)

/** Set-password: choose a password through a link from the operator (doc/gui/sign-in.md). */
export function SetPasswordPage() {
  // The token sits after `#`, so it never reaches a request line or a log.
  const [token] = useState(() => tokenOfHash(window.location.hash))
  const [link, setLink] = useState<LinkLookupResult | null>(token === null ? { kind: 'expired' } : null)
  const [form, setForm] = useState<SetPasswordForm>({ password: '', repeat: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The password is saved, but the account has a second factor: the browser
  // is not signed in, and the sign-in page's code step follows.
  const [savedWithCode, setSavedWithCode] = useState(false)

  useEffect(() => {
    if (token === null) return
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const found = await lookupLink(token!, accountsApi)
      if (signal.aborted) return
      setLink(found)
    }
    load()
    return () => controller.abort()
  }, [token])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (saving || token === null) return
    setSaving(true)
    setError(null)
    const result = await saveNewPassword(token, form, accountsApi)
    if (result.kind === 'saved') {
      window.location.href = '/'
      return
    }
    if (result.kind === 'code') {
      setSavedWithCode(true)
      return
    }
    setError(result.message)
    setSaving(false)
  }

  if (link === null) return <AuthPage><p className="page__empty"><Trans>Loading...</Trans></p></AuthPage>
  if (link.kind === 'expired') return <AuthPage><div className="flash flash--error" role="alert">{linkExpiredMessage()}</div></AuthPage>
  if (link.kind === 'failed') return <AuthPage><div className="flash flash--error" role="alert">{link.message}</div></AuthPage>

  if (savedWithCode) {
    return (
      <AuthPage>
        <p className="auth-card__lead"><Trans>Password saved. Sign in with it and a code from your app.</Trans></p>
        <button type="button" className="button button--main auth-card__submit" onClick={() => {
          window.location.href = '/sign-in?username=' + encodeURIComponent(link.username)
        }}>
          <Trans>Sign in</Trans>
        </button>
      </AuthPage>
    )
  }

  return (
    <AuthPage>
      <form onSubmit={onSubmit}>
        <p className="auth-card__lead"><Trans>Choose a password for <strong>{link.username}</strong></Trans></p>
        <input type="text" className="visually-hidden" value={link.username} autoComplete="username" readOnly tabIndex={-1} aria-hidden="true" />
        <PasswordField label={i18n._('New password')} value={form.password} onChange={value => setForm(f => ({ ...f, password: value }))} autoComplete="new-password" reveal autoFocus />
        <PasswordField label={i18n._('Repeat')} value={form.repeat} onChange={value => setForm(f => ({ ...f, repeat: value }))} autoComplete="new-password" hint={passwordHint()} />
        {error && <div className="flash flash--error" role="alert">{error}</div>}
        <button type="submit" className="button button--main auth-card__submit" disabled={saving}>
          {saving ? <Trans>Saving...</Trans> : <Trans>Save</Trans>}
        </button>
      </form>
    </AuthPage>
  )
}
