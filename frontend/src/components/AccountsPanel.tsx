import { useCallback, useEffect, useRef, useState } from 'react'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { ConfirmModal } from '@/components/ConfirmModal'
import { LinkModal } from '@/components/LinkModal'
import {
  accountActions, accountRowOf, makeAdminText, removeAccount, removeText, resetPassword, resetPasswordText, setAdmin,
} from '@/lib/instance'
import type { AccountAction, AccountRow } from '@/lib/instance'

const accountsApi = new AccountsApi(apiConfig)

const actionLabels: Record<AccountAction, string> = {
  'make-admin': 'Make admin',
  'remove-admin': 'Remove admin',
  'reset-password': 'Reset password',
  remove: 'Remove',
}

/** An action that waits for the admin's confirmation, on one account. */
interface Pending {
  action: 'make-admin' | 'reset-password' | 'remove'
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

  function chooseAction(username: string, action: AccountAction) {
    setMenuFor(null)
    if (action === 'remove-admin') {
      // Applied at once, with no confirmation.
      run(() => setAdmin(username, false, accountsApi))
      return
    }
    setPending({ action, username })
  }

  async function onConfirm() {
    if (!pending || acting) return
    const { action, username } = pending
    if (action === 'reset-password') {
      setActing(true)
      setActionError(null)
      const result = await resetPassword(username, window.location.origin, accountsApi)
      setPending(null)
      if ('link' in result) setResetLink({ username, link: result.link })
      else setActionError(result.message)
      await reload()
      setActing(false)
      return
    }
    setPending(null)
    await run(() => action === 'make-admin' ? setAdmin(username, true, accountsApi) : removeAccount(username, accountsApi))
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
                            className={'menu__item' + (action === 'remove' ? ' menu__item--danger' : '')}
                            onClick={() => chooseAction(row.username, action)}
                          >{actionLabels[action]}</button>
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
      {pending?.action === 'make-admin' && (
        <ConfirmModal
          title="Make admin"
          text={makeAdminText(pending.username)}
          confirmLabel="Make admin"
          busy={acting}
          onCancel={() => setPending(null)}
          onConfirm={onConfirm}
        />
      )}
      {pending?.action === 'reset-password' && (
        <ConfirmModal
          title="Reset password"
          text={resetPasswordText(pending.username)}
          confirmLabel="Reset password"
          busy={acting}
          onCancel={() => setPending(null)}
          onConfirm={onConfirm}
        />
      )}
      {pending?.action === 'remove' && (
        <ConfirmModal
          title="Remove account"
          text={removeText(pending.username)}
          confirmLabel="Remove"
          danger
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
