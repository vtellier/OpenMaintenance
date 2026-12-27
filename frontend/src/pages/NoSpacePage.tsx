import { useEffect, useId, useState } from 'react'
import type { FormEvent } from 'react'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { DrawingPicker } from '@/components/DrawingPicker'
import { Icon } from '@/components/icons'
import { useNewSpace } from '@/hooks/useNewSpace'
import { accountViewOf } from '@/lib/passwordForm'
import { MAX_SPACE_NAME } from '@/lib/spaces'
import { i18n } from '@lingui/core'

const accountsApi = new AccountsApi(apiConfig)

/**
 * What `/` shows an account in no space: Create your first space
 * (doc/gui/spaces.md). Create space works as the New space dialog's Create.
 */
export function NoSpacePage() {
  // The username, once the session has loaded; null before, and when it names no account.
  const [username, setUsername] = useState<string | null>(null)
  const { name, setName, drawing, setDrawing, error, creating, canCreate, create } = useNewSpace()
  const fieldId = useId()

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      try {
        const view = accountViewOf(await accountsApi.getSession({ signal }))
        if (signal.aborted) return
        if (view?.kind === 'signed-in') setUsername(view.username)
      } catch {
        // A 401 has sent the browser to the sign-in page; with no answer the greeting has no name.
      }
    }
    load()
    return () => controller.abort()
  }, [])

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    create()
  }

  return (
    <section className="page first-space">
      {/* On a phone Settings is this gear, as on Home (doc/gui/navigation.md,
          "Navigation pattern"): without it an account in no space has no way
          to Settings, and so no Sign out. From 1024 px up the top bar carries
          Settings, so the gear hides. */}
      <a className="icon-button first-space__gear" href="/settings" aria-label="Settings">
        <Icon name="gear" />
      </a>
      <h1>{username === null ? i18n._('Welcome.') : i18n._('Welcome, {0}.', { 0: username })}</h1>
      <p>You are not in any space yet. A space holds equipment and their maintenance, shared with the people you invite.</p>
      <form className="first-space__form" onSubmit={onSubmit}>
        <div className="form-field first-space__field">
          <label className="form-field__label" htmlFor={fieldId}>Name</label>
          <input
            id={fieldId}
            value={name}
            maxLength={MAX_SPACE_NAME}
            placeholder="Our boat"
            onChange={e => setName(e.target.value)}
          />
          {error && <p className="form-field__error" role="alert">{error}</p>}
        </div>
        <div className="form-field first-space__field">
          <span className="form-field__label">Drawing</span>
          <DrawingPicker value={drawing} onChange={setDrawing} label="Drawing" />
        </div>
        <button type="submit" className="button button--main" disabled={creating || !canCreate}>Create space</button>
      </form>
      <p className="page__empty">To join someone else's space, ask one of its owners for an invite link.</p>
    </section>
  )
}
