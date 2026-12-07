import { useCallback, useEffect, useRef, useState } from 'react'
import { InvitesApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { LinkModal } from '@/components/LinkModal'
import { cancelInvite, createInvite, inviteRowOf } from '@/lib/instance'
import type { InviteRow } from '@/lib/instance'

const invitesApi = new InvitesApi(apiConfig)

/** Settings → Instance → Invites (doc/gui/settings.md): create an invite, and the pending ones. */
export function InvitesPanel() {
  // Null until the list has loaded.
  const [rows, setRows] = useState<InviteRow[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  // What the last Create or Cancel said when it failed.
  const [actionError, setActionError] = useState<string | null>(null)
  // The link just created: shown once in a dialog.
  const [link, setLink] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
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

  async function onCreate() {
    if (busy) return
    setBusy(true)
    setActionError(null)
    const result = await createInvite(window.location.origin, invitesApi)
    if ('link' in result) setLink(result.link)
    else setActionError(result.message)
    await reload()
    setBusy(false)
  }

  async function cancelPending(id: number) {
    if (busy) return
    setBusy(true)
    setActionError(null)
    const failure = await cancelInvite(id, invitesApi)
    if (failure !== null) setActionError(failure)
    await reload()
    setBusy(false)
  }

  return (
    <div className="settings-subsection">
      <div className="settings-subsection__header">
        <h3 className="settings-subsection__title">Invites</h3>
        <button type="button" className="btn btn--small" onClick={onCreate} disabled={busy}>Create invite</button>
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
              <button type="button" className="btn btn--small" onClick={() => cancelPending(row.id)} disabled={busy}>Cancel</button>
            </div>
          ))}
        </div>
      )}
      {actionError && <div className="flash flash--error" role="alert">{actionError}</div>}
      {link && (
        <LinkModal
          title="Invite link"
          link={link}
          note="Valid for 7 days, once. Anyone with this link can create an account."
          onClose={() => setLink(null)}
        />
      )}
    </div>
  )
}
