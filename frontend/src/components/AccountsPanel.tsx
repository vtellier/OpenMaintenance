import { useCallback, useEffect, useRef, useState } from 'react'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { LinkModal } from '@/components/LinkModal'
import { accountActionInfo, accountActions, accountRowOf, removeAccount, resetPassword, setAdmin } from '@/lib/instance'
import type { AccountAction, AccountRow } from '@/lib/instance'

const accountsApi = new AccountsApi(apiConfig)

/** An action that waits for the admin's confirmation, on one account. */
interface Pending {
  action: AccountAction
  username: string
}

/** The link a password reset gave, to send to the account. */
interface ResetLink {
  username: string
  link: string
}

/**
 * Settings → Instance → Accounts (doc/gui/settings.md): every account, and
 * what an admin can do to the others. `me` is the signed-in username.
 */
export function AccountsPanel({ me }: { me: string }) {
  // Null until the list has loaded.
  const [rows, setRows] = useState<AccountRow[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  // What the last action said when it failed, under the list.
  const [actionError, setActionError] = useState<string | null>(null)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [resetLink, setResetLink] = useState<ResetLink | null>(null)
  const [acting, setActing] = useState(false)
  // Counts the reloads, so that an older answer never overwrites a newer one.
  const reloads = useRef(0)

  const reload = useCallback(async (signal?: AbortSignal) => {
    const call = ++reloads.current
    try {
      const accounts = await accountsApi.listAccounts({ signal })
      if (signal?.aborted || call !== reloads.current) return
      const now = new Date()
      setRows(accounts.map(a => accountRowOf(a, me, now)))
      setLoadError(null)
    } catch {
      if (signal?.aborted || call !== reloads.current) return
      setLoadError('Could not load the accounts.')
    }
  }, [me])

  useEffect(() => {
    const controller = new AbortController()
    reload(controller.signal)
    return () => {
      controller.abort()
      reloads.current += 1
    }
  }, [reload])

  /** Runs an action: shows the reason under the list when it fails, and reloads either way (the list may have changed). */
  async function run(request: () => Promise<string | null>) {
    if (acting) return
    setActing(true)
    setActionError(null)
    const failure = await request()
    if (failure !== null) setActionError(failure)
    await reload()
    setActing(false)
  }

  /** What an action does to an account: resolves to null on success, or to the reason it failed. */
  async function perform(action: AccountAction, username: string): Promise<string | null> {
    if (action === 'make-admin') return setAdmin(username, true, accountsApi)
    if (action === 'remove-admin') return setAdmin(username, false, accountsApi)
    if (action === 'remove') return removeAccount(username, accountsApi)
    const result = await resetPassword(username, window.location.origin, accountsApi)
    if ('link' in result) {
      setResetLink({ username, link: result.link })
      return null
    }
    return result.message
  }

  function chooseAction(username: string, action: AccountAction) {
    setMenuFor(null)
    if (accountActionInfo[action].needsConfirmation) setPending({ action, username })
    else run(() => perform(action, username))
  }

  async function onConfirm() {
    if (!pending || acting) return
    const { action, username } = pending
    setPending(null)
    await run(() => perform(action, username))
  }

  return (
    <div className="settings-subsection">
      <div className="settings-subsection__header">
        <h3 className="settings-subsection__title">Accounts</h3>
      </div>
      {loadError && <div className="flash flash--error" role="alert">{loadError}</div>}
      {rows && (
        <div className="instance-list">
          {rows.map(row => (
            <div key={row.username} className="instance-row account-row">
              <div className="instance-row__main">
                <span className="instance-row__name">{row.username}{row.roleSuffix}{row.you && ' (you)'}</span>
                <span className="instance-row__meta">{row.createdAt}</span>
                {row.passwordNotChosen && <span className="instance-row__meta">Password not chosen yet</span>}
                <span className="instance-row__meta">{row.lastSeen}</span>
              </div>
              {!row.you && (
                <div className="instance-row__menu">
                  <button
                    type="button"
                    className="btn btn--small"
                    aria-label={'Actions for ' + row.username}
                    aria-expanded={menuFor === row.username}
                    onClick={() => setMenuFor(menuFor === row.username ? null : row.username)}
                  >{'⋯'}</button>
                  {menuFor === row.username && (
                    <>
                      <div className="menu__backdrop" onClick={() => setMenuFor(null)}></div>
                      <div className="menu">
                        {accountActions(row).map(action => (
                          <button
                            key={action}
                            type="button"
                            className={'menu__item' + (accountActionInfo[action].danger ? ' menu__item--danger' : '')}
                            onClick={() => chooseAction(row.username, action)}
                          >{accountActionInfo[action].label}</button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {actionError && <div className="flash flash--error" role="alert">{actionError}</div>}
      {pending && (
        <ConfirmModal
          title={accountActionInfo[pending.action].title}
          text={accountActionInfo[pending.action].text(pending.username)}
          confirmLabel={accountActionInfo[pending.action].confirmLabel}
          danger={accountActionInfo[pending.action].danger}
          busy={acting}
          onCancel={() => setPending(null)}
          onConfirm={onConfirm}
        />
      )}
      {resetLink && (
        <LinkModal
          title={'Password link for ' + resetLink.username}
          link={resetLink.link}
          note="Valid for 24 hours, once."
          onClose={() => setResetLink(null)}
        />
      )}
    </div>
  )
}

interface ConfirmModalProps {
  title: string
  text: string
  /** The button that goes ahead. */
  confirmLabel: string
  /** Shows the confirm button in the danger style. */
  danger: boolean
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}

/** A question with Cancel and a confirm button, for an action on an account. */
function ConfirmModal({ title, text, confirmLabel, danger, busy, onCancel, onConfirm }: ConfirmModalProps) {
  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget && !busy) onCancel() }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="modal__title">{title}</h2>
        <p className="confirm-text">{text}</p>
        <div className="modal__actions">
          <button type="button" className="btn" onClick={onCancel} disabled={busy} autoFocus>Cancel</button>
          <button type="button" className={'btn ' + (danger ? 'btn--danger' : 'btn--accent')} onClick={onConfirm} disabled={busy}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
