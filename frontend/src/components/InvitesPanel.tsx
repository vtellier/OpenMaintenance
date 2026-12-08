import { useCallback, useEffect, useRef, useState } from 'react'
import { InvitesApi, SpacesApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { LinkModal } from '@/components/LinkModal'
import { cancelInvite, createInvite, inviteRowOf } from '@/lib/instance'
import type { InviteRow } from '@/lib/instance'
import { cancelSpaceInvite, createSpaceInvite, spaceInviteNote } from '@/lib/spaceInvites'

const invitesApi = new InvitesApi(apiConfig)
const spacesApi = new SpacesApi(apiConfig)

/** The space whose invites the panel manages. */
interface InvitesSpace {
  slug: string
  name: string
}

/**
 * Create an invite, and the pending ones: the admin's, in Settings → Instance
 * (doc/gui/settings.md), or, given a `space`, the invites into that space, on
 * its page (doc/gui/spaces.md, "Invites").
 */
export function InvitesPanel({ space }: { space?: InvitesSpace }) {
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
  // The effect depends on the address, not on the `space` object, which is new at each render.
  const slug = space?.slug

  const reload = useCallback(async (signal?: AbortSignal) => {
    const call = ++reloads.current
    try {
      const invites = slug !== undefined
        ? await spacesApi.listSpaceInvites({ slug }, { signal })
        : await invitesApi.listInvites({ signal })
      if (signal?.aborted || call !== reloads.current) return
      const now = new Date()
      setRows(invites.map(i => inviteRowOf(i, now)))
      setLoadError(null)
    } catch {
      if (signal?.aborted || call !== reloads.current) return
      setLoadError('Could not load the invites.')
    }
  }, [slug])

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
    const result = space
      ? await createSpaceInvite(space.slug, window.location.origin, spacesApi)
      : await createInvite(window.location.origin, invitesApi)
    if ('link' in result) setLink(result.link)
    else setActionError(result.message)
    await reload()
    setBusy(false)
  }

  async function cancelPending(id: number) {
    if (busy) return
    setBusy(true)
    setActionError(null)
    const failure = space ? await cancelSpaceInvite(id, invitesApi) : await cancelInvite(id, invitesApi)
    if (failure !== null) setActionError(failure)
    await reload()
    setBusy(false)
  }

  return (
    <div className={space ? undefined : 'settings-subsection'}>
      <div className="settings-subsection__header">
        {space
          ? <h2 className="settings-section__title settings-section__title--inline">Invites</h2>
          : <h3 className="settings-subsection__title">Invites</h3>}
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
          note={space ? spaceInviteNote(space.name) : 'Valid for 7 days, once. Anyone with this link can create an account.'}
          onClose={() => setLink(null)}
        />
      )}
    </div>
  )
}
