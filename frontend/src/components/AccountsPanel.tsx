import { useCallback, useEffect, useRef, useState } from 'react'
import { AccountsApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { accountRowOf } from '@/lib/instance'
import type { AccountRow } from '@/lib/instance'

const accountsApi = new AccountsApi(apiConfig)

/**
 * Settings → Instance → Accounts (doc/gui/settings.md): every account, and
 * what an admin can do to the others. `me` is the signed-in username.
 */
export function AccountsPanel({ me }: { me: string }) {
  // Null until the list has loaded.
  const [rows, setRows] = useState<AccountRow[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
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
                {row.passwordNotChosen && <span className="instance-row__meta">Password not chosen yet</span>}
                <span className="instance-row__meta">{row.lastSeen}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
