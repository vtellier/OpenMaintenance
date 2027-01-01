import { useEffect, useId, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { EquipmentApi, InterventionApi, SpacesApi, TaskApi } from '@generated/api'
import type { Space } from '@generated/api/models/Space'
import { apiConfig } from '@/api/config'
import { SpaceGone } from '@/components/SpaceGone'
import { apiToday } from '@/lib/calendar-date'
import { spaceGone } from '@/lib/spaces'
import { spacePath } from '@/lib/spaceAddress'
import { canDeleteSpace, deleteCountsOf, deleteSpace, deleteSummary } from '@/lib/spaceDelete'
import type { DeleteCounts } from '@/lib/spaceDelete'
import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'

const spacesApi = new SpacesApi(apiConfig)
const equipmentApi = new EquipmentApi(apiConfig)
const taskApi = new TaskApi(apiConfig)
const interventionApi = new InterventionApi(apiConfig)

/** What the page shows once loaded: the space, what deleting takes with it, and how many people lose access. */
interface Loaded {
  space: Space
  counts: DeleteCounts
  members: number
}

/**
 * The delete page (doc/gui/spaces.md, "Delete page"): for an owner. Counts what
 * goes from the space's own lists, and deletes it once its name is typed.
 */
export function SpaceDeletePage({ slug }: { slug: string }) {
  const backHref = spacePath(slug, '/space')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState(false)
  // The space is gone since the page opened.
  const [gone, setGone] = useState(false)
  const [typed, setTyped] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fieldId = useId()

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      try {
        const [spaces, members, equipments, tasks, interventions] = await Promise.all([
          spacesApi.listSpaces({ signal }),
          spacesApi.listSpaceMembers({ slug }, { signal }),
          equipmentApi.listEquipments({ slug }, { signal }),
          taskApi.listTasks({ slug, today: apiToday() }, { signal }),
          interventionApi.listInterventions({ slug }, { signal }),
        ])
        if (signal.aborted) return
        const space = spaces.find(s => s.slug === slug)
        if (!space) {
          setGone(true)
          return
        }
        setLoaded({ space, counts: deleteCountsOf(equipments, tasks, interventions), members: members.length })
      } catch {
        if (signal.aborted) return
        setLoadError(true)
      }
    }
    load()
    return () => controller.abort()
  }, [slug])

  async function onDelete(e: FormEvent) {
    e.preventDefault()
    if (deleting || !loaded || !canDeleteSpace(loaded.space.name, typed)) return
    setDeleting(true)
    setError(null)
    const failure = await deleteSpace(slug, spacesApi)
    if (failure === null) {
      // `/` opens another space, or Create your first space.
      window.location.href = '/'
      return
    }
    if (failure === spaceGone) {
      setGone(true)
      setDeleting(false)
      return
    }
    setError(failure)
    setDeleting(false)
  }

  let content: ReactNode
  if (gone) content = <SpaceGone />
  else if (loadError) content = <p className="page__empty"><Trans>Failed to load the space.</Trans></p>
  else if (!loaded) content = <p className="page__empty"><Trans>Loading...</Trans></p>
  else {
    const { space, counts, members } = loaded
    content = (
      <form onSubmit={onDelete}>
        <h1>{i18n._('Delete {0}?', { 0: space.name })}</h1>

        {error && <div className="flash flash--error" role="alert">{error}</div>}

        <p className="confirm-text">{deleteSummary(counts, members)}</p>

        <div className="form-field">
          <label className="form-field__label" htmlFor={fieldId}><Trans>Type {space.name} to confirm</Trans></label>
          <input id={fieldId} value={typed} autoComplete="off" onChange={e => setTyped(e.target.value)} />
        </div>

        <div className="form__actions">
          <a href={backHref} className="button button--secondary"><Trans>Cancel</Trans></a>
          <button type="submit" className="button button--danger" disabled={deleting || !canDeleteSpace(space.name, typed)}>
            {deleting ? <Trans>Deleting…</Trans> : <Trans>Delete space</Trans>}
          </button>
        </div>
      </form>
    )
  }

  return (
    <section className="page">
      <a href={backHref} className="back-link"><Trans>&larr; Back</Trans></a>
      {content}
    </section>
  )
}
