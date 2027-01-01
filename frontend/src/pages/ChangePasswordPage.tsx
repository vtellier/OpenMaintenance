import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { i18n } from '@lingui/core'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { PasswordField } from '@/components/PasswordField'
import { changePassword, loadPasswordChangeAccount, passwordChangedSearch, passwordHint } from '@/lib/passwordForm'
import type { ChangePasswordForm } from '@/lib/passwordForm'
import { Trans } from '@lingui/react/macro'

const accountsApi = new AccountsApi(apiConfig)

const emptyForm: ChangePasswordForm = { currentPassword: '', newPassword: '', repeat: '' }

/** Change password (doc/gui/settings.md, "Change password page"). */
export function ChangePasswordPage() {
  // The username of the signed-in account, null until the session has loaded.
  const [username, setUsername] = useState<string | null>(null)
  const [form, setForm] = useState<ChangePasswordForm>(emptyForm)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Shown only when signed in. Without a session the 401 sends the browser to
  // the sign-in page; on an open instance there is nothing to change.
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const account = await loadPasswordChangeAccount(accountsApi, signal)
      if (signal.aborted) return
      if (account.kind === 'ready') setUsername(account.username)
      else if (account.kind === 'none') window.location.replace('/settings')
      else setError(account.message)
    }
    load()
    return () => controller.abort()
  }, [])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    setError(null)
    const result = await changePassword(form, accountsApi)
    if (result.kind === 'changed') {
      window.location.href = '/settings' + passwordChangedSearch
      return
    }
    setError(result.message)
    if (result.clearCurrent) setForm(f => ({ ...f, currentPassword: '' }))
    setSaving(false)
  }

  const set = (field: keyof ChangePasswordForm) => (value: string) => setForm(f => ({ ...f, [field]: value }))

  let content
  if (username !== null) {
    content = (
      <form className="form-page" onSubmit={onSubmit}>
        <input type="text" className="visually-hidden" value={username} autoComplete="username" readOnly tabIndex={-1} aria-hidden="true" />
        <PasswordField label={i18n._('Current password')} value={form.currentPassword} onChange={set('currentPassword')} autoComplete="current-password" autoFocus />
        <PasswordField label={i18n._('New password')} value={form.newPassword} onChange={set('newPassword')} autoComplete="new-password" hint={passwordHint()} />
        <PasswordField label={i18n._('Repeat')} value={form.repeat} onChange={set('repeat')} autoComplete="new-password" />
        <p className="page__hint"><Trans>Changing your password also ends the access of your connected AI agents.</Trans></p>
        {error && <div className="flash flash--error" role="alert">{error}</div>}
        <div className="form__actions">
          <button type="submit" className="button button--main" disabled={saving}>{saving ? <Trans>Saving...</Trans> : <Trans>Save</Trans>}</button>
        </div>
      </form>
    )
  } else if (error) {
    content = <div className="flash flash--error" role="alert">{error}</div>
  } else {
    content = <p className="page__empty"><Trans>Loading...</Trans></p>
  }

  return (
    <section className="page">
      <a href="/settings" className="back-link"><Trans>&larr; Back</Trans></a>
      <h1><Trans>Change password</Trans></h1>
      {content}
    </section>
  )
}
