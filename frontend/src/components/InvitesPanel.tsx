import { useCallback, useEffect, useRef, useState } from 'react'
import { InvitesApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { inviteRowOf } from '@/lib/instance'
import type { InviteRow } from '@/lib/instance'

const invitesApi = new InvitesApi(apiConfig)

/** Settings → Instance → Invites (doc/gui/settings.md): the pending invites. */
export function InvitesPanel() {
  // Null until the list has loaded.
  const [rows, setRows] = useState<InviteRow[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  // Counts the reloads, so that an older answer never overwrites a newer one.
  const reloads = useRef(0)

  const reload = useCallback(async (signal?: AbortSignal) => {
    const call = ++reloads.current
    try {
      const invites = await invitesApi.listInvites({ signal })
      if (signal?.aborted || call !== reloads.current) return
      const now = new Date()
      setRows(invites.map(i => inviteRowOf(i, now)))
      setLoadError(null)
    } catch {
      if (signal?.aborted || call !== reloads.current) return
      setLoadError('Could not load the invites.')
    }
  }, [])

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
        <h3 className="settings-subsection__title">Invites</h3>
      </div>
      {loadError && <div className="flash flash--error" role="alert">{loadError}</div>}
      {rows && rows.length === 0 && <p className="backup-files__empty">No pending invites.</p>}
      {rows && rows.length > 0 && (
        <div className="instance-list">
          {rows.map(row => (
            <div key={row.id} className="instance-row invite-row">
              <div className="instance-row__main">
                <span className="instance-row__name">{row.createdBy}</span>
                <span className="instance-row__meta">{row.createdAt}</span>
                <span className="instance-row__meta">{row.expires}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
