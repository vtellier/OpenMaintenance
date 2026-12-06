import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { AuthPage } from '@/components/AuthPage'
import { PasswordField } from '@/components/PasswordField'
import { linkExpiredMessage, lookupLink, passwordFormProblem, passwordHint, saveNewPassword, tokenOfHash } from '@/lib/passwordForm'
import type { LinkLookupResult } from '@/lib/passwordForm'

const accountsApi = new AccountsApi(apiConfig)

/** Set-password: choose a password through a link from the operator (doc/gui/sign-in.md). */
export function SetPasswordPage() {
  // The token sits after `#`, so it never reaches a request line or a log.
  const [token] = useState(() => tokenOfHash(window.location.hash))
  const [link, setLink] = useState<LinkLookupResult | null>(token === null ? { kind: 'expired' } : null)
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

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
    const problem = passwordFormProblem(password, repeat)
    if (problem) {
      setError(problem)
      return
    }
    setSaving(true)
    setError(null)
    const failure = await saveNewPassword(token, password, accountsApi)
    if (failure === null) {
      window.location.href = '/'
      return
    }
    setError(failure)
    setSaving(false)
  }

  if (link === null) return <AuthPage><p className="page__empty">Loading...</p></AuthPage>
  if (link.kind === 'expired') return <AuthPage><div className="flash flash--error" role="alert">{linkExpiredMessage}</div></AuthPage>
  if (link.kind === 'failed') return <AuthPage><div className="flash flash--error" role="alert">{link.message}</div></AuthPage>

  return (
    <AuthPage>
      <form onSubmit={onSubmit}>
        <p className="auth-card__lead">Choose a password for <strong>{link.username}</strong></p>
        <input type="text" className="visually-hidden" value={link.username} autoComplete="username" readOnly tabIndex={-1} aria-hidden="true" />
        <PasswordField label="New password" value={password} onChange={setPassword} autoComplete="new-password" reveal autoFocus />
        <PasswordField label="Repeat" value={repeat} onChange={setRepeat} autoComplete="new-password" hint={passwordHint} />
        <button type="submit" className="btn btn--accent auth-card__submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        {error && <div className="flash flash--error" role="alert">{error}</div>}
      </form>
    </AuthPage>
  )
}
