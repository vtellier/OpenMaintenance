import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'
import type { Invite } from '@generated/api/models/Invite'
import { LinkModal } from '@/components/LinkModal'
import { inviteRowOf } from '@/lib/instance'
import type { InviteRow, LinkResult } from '@/lib/instance'

/** Where a list of invites comes from and goes: the admin's, or one space's. */
export interface InvitesSource {
  list: (signal?: AbortSignal) => Promise<Invite[]>
  /** Creates an invite: the link to show, or the reason it failed. */
  create: () => Promise<LinkResult>
  /** Cancels an invite: null, or the reason it failed. */
  cancel: (id: number) => Promise<string | null>
}

interface InvitesPanelProps {
  source: InvitesSource
  /** The "Invites" heading, which is not the same level on both screens. */
  heading: ReactNode
  /** What the dialog says about the link. */
  note: string
  className?: string
}

/**
 * Create an invite, and the pending ones: the one shell of the admin's invites
 * (`AdminInvites`) and a space's (`SpaceInvites`). `source` must keep its
 * identity between renders, since the list reloads when it changes.
 */
export function InvitesPanel({ source, heading, note, className }: InvitesPanelProps) {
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
      const invites = await source.list(signal)
      if (signal?.aborted || call !== reloads.current) return
      const now = new Date()
      setRows(invites.map(i => inviteRowOf(i, now)))
      setLoadError(null)
    } catch {
      if (signal?.aborted || call !== reloads.current) return
      setLoadError(i18n._('Could not load the invites.'))
    }
  }, [source])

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
    const result = await source.create()
    if ('link' in result) setLink(result.link)
    else setActionError(result.message)
    await reload()
    setBusy(false)
  }

  async function cancelPending(id: number) {
    if (busy) return
    setBusy(true)
    setActionError(null)
    const failure = await source.cancel(id)
    if (failure !== null) setActionError(failure)
    await reload()
    setBusy(false)
  }

  return (
    <div className={className}>
      <div className="settings-subsection__header">
        {heading}
        <button type="button" className="button button--secondary" onClick={onCreate} disabled={busy}><Trans>Create invite</Trans></button>
      </div>
      {loadError && <div className="flash flash--error" role="alert">{loadError}</div>}
      {rows && rows.length === 0 && <p className="backup-files__empty"><Trans>No pending invites.</Trans></p>}
      {rows && rows.length > 0 && (
        <div className="instance-list">
          {rows.map(row => (
            <div key={row.id} className="instance-row invite-row">
              <div className="instance-row__main">
                <span className="instance-row__name">{row.createdBy}</span>
                <span className="instance-row__meta">{row.createdAt}</span>
                <span className="instance-row__meta">{row.expires}</span>
              </div>
              <button type="button" className="button button--secondary" onClick={() => cancelPending(row.id)} disabled={busy}><Trans>Cancel</Trans></button>
            </div>
          ))}
        </div>
      )}
      {actionError && <div className="flash flash--error" role="alert">{actionError}</div>}
      {link && <LinkModal title={i18n._('Invite link')} link={link} note={note} onClose={() => setLink(null)} />}
    </div>
  )
}
