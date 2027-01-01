import { useEffect, useState } from 'react'
import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'
import { SpacesApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { NewSpaceModal } from '@/components/NewSpaceModal'
import { spaceRowsOf } from '@/lib/spaces'
import type { SpaceRow } from '@/lib/spaces'

const spacesApi = new SpacesApi(apiConfig)

/**
 * Settings → Spaces (doc/gui/settings.md): the account's spaces, each with its
 * role and a link to its page, and + New space. Not shown on an open instance.
 */
export function SpacesSection() {
  // Null until the list has loaded.
  const [rows, setRows] = useState<SpaceRow[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      try {
        const spaces = await spacesApi.listSpaces({ signal })
        if (signal.aborted) return
        setRows(spaceRowsOf(spaces))
      } catch {
        if (signal.aborted) return
        setLoadError(i18n._('Could not load your spaces.'))
      }
    }
    load()
    return () => controller.abort()
  }, [])

  return (
    <section className="settings-section">
      <h2 className="settings-section__title"><Trans>Spaces</Trans></h2>
      {loadError && <div className="flash flash--error" role="alert">{loadError}</div>}
      {rows && rows.length === 0 && <p className="settings-about__line"><Trans>You are not in any space yet.</Trans></p>}
      {rows && rows.length > 0 && (
        <div className="instance-list">
          {rows.map(row => (
            <a key={row.slug} href={row.href} className="instance-row space-row">
              <span className="instance-row__main">
                <span className="instance-row__name">{row.name}</span>
                <span className="instance-row__meta">{row.role}</span>
              </span>
            </a>
          ))}
        </div>
      )}
      {rows && (
        <div className="account-actions">
          <button type="button" className="button button--secondary" onClick={() => setCreating(true)}><Trans>+ New space</Trans></button>
        </div>
      )}
      {creating && <NewSpaceModal onClose={() => setCreating(false)} />}
    </section>
  )
}
