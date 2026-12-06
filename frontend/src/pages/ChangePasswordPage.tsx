import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { PasswordField } from '@/components/PasswordField'
import { accountViewOf, changePassword, passwordChangedSearch, passwordHint } from '@/lib/passwordForm'

const accountsApi = new AccountsApi(apiConfig)

/** Change password (doc/gui/settings.md, "Change password page"). */
export function ChangePasswordPage() {
  // The username of the signed-in account, null until the session has loaded.
  const [username, setUsername] = useState<string | null>(null)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Shown only when signed in. Without a session the 401 sends the browser to
  // the sign-in page; on an open instance there is nothing to change.
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      try {
        const view = accountViewOf(await accountsApi.getSession({ signal }))
        if (signal.aborted) return
        if (view?.kind === 'signed-in') setUsername(view.username)
        else window.location.replace('/settings')
      } catch {
        if (signal.aborted) return
        setError('⚠ Could not reach the OpenMaintenance server.')
      }
    }
    load()
    return () => controller.abort()
  }, [])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    setError(null)
    const result = await changePassword({ currentPassword, newPassword, repeat }, accountsApi)
    if (result.kind === 'changed') {
      window.location.href = '/settings' + passwordChangedSearch
      return
    }
    setError(result.message)
    if (result.clearCurrent) setCurrentPassword('')
    setSaving(false)
  }

  return (
    <section className="page">
      <a href="/settings" className="back-link">&larr; Back</a>
      <h1>Change password</h1>
      {username === null
        ? (error ? <div className="flash flash--error" role="alert">{error}</div> : <p className="page__empty">Loading...</p>)
        : (
          <form className="form-page" onSubmit={onSubmit}>
            <input type="text" className="visually-hidden" value={username} autoComplete="username" readOnly tabIndex={-1} aria-hidden="true" />
            <PasswordField label="Current password" value={currentPassword} onChange={setCurrentPassword} autoComplete="current-password" autoFocus />
            <PasswordField label="New password" value={newPassword} onChange={setNewPassword} autoComplete="new-password" hint={passwordHint} />
            <PasswordField label="Repeat" value={repeat} onChange={setRepeat} autoComplete="new-password" />
            {error && <div className="flash flash--error" role="alert">{error}</div>}
            <div className="form__actions">
              <a href="/settings" className="btn">Cancel</a>
              <button type="submit" className="btn btn--accent" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        )}
    </section>
  )
}
