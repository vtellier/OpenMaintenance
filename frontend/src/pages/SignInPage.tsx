import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { AuthPage } from '@/components/AuthPage'
import { PasswordField } from '@/components/PasswordField'
import { nextOf, signIn } from '@/lib/signIn'
import type { SignInRequest } from '@generated/api/models/SignInRequest'

const accountsApi = new AccountsApi(apiConfig)

/** Sign-in (doc/gui/sign-in.md, "Sign-in page"). */
export function SignInPage() {
  const [checking, setChecking] = useState(true)
  const [form, setForm] = useState<SignInRequest>({ username: '', password: '' })
  const [signingIn, setSigningIn] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Already signed in, or an open instance: nothing to sign in to. A 401
  // (not signed in) or no answer shows the form.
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
    setError(result.message)
    if (result.clearPassword) setForm(f => ({ ...f, password: '' }))
    setSigningIn(false)
  }

  if (checking) {
    return <AuthPage><p className="page__empty">Loading...</p></AuthPage>
  }

  return (
    <AuthPage>
      <form onSubmit={onSubmit}>
        <div className="form-field">
          <label className="form-field__label" htmlFor="sign-in-username">Username</label>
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
        <PasswordField label="Password" value={form.password} onChange={value => setForm(f => ({ ...f, password: value }))} autoComplete="current-password" reveal />
        <button type="submit" className="btn btn--accent auth-card__submit" disabled={signingIn}>
          {signingIn ? 'Signing in…' : 'Sign in'}
        </button>
        {error && <div className="flash flash--error" role="alert">{error}</div>}
      </form>
      <p className="auth-card__note">Forgot your password? Ask the person who runs this OpenMaintenance.</p>
    </AuthPage>
  )
}
