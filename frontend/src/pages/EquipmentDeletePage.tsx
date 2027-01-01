import { i18n } from '@lingui/core'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { EquipmentApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { PageTopBar } from '@/components/PageTopBar'
import { apiToday } from '@/lib/calendar-date'
import { equipmentLoadError } from '@/lib/equipmentDetail'
import { deleteEquipment, deleteEquipmentQuestion } from '@/lib/equipmentForm'
import { DECOMMISSIONED_AT_HASH } from '@/lib/incomplete'
import { toEquipmentRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'
import { Trans } from '@lingui/react/macro'

const equipmentApi = new EquipmentApi(apiConfig)
const taskApi = new TaskApi(apiConfig)

/**
 * Delete equipment: asks first, then deletes the equipment with its tasks,
 * interventions and files, and opens the Equipments list
 * (doc/gui/equipments.md, "Flow: Delete an equipment"). Set it out of
 * service opens the edit form at the out-of-service date instead, and Keep
 * it returns to the equipment page, changing nothing.
 */
export function EquipmentDeletePage({ slug, equipmentId }: { slug: string; equipmentId: number }) {
  const backHref = spacePath(slug, '/equipments/' + equipmentId)
  const [name, setName] = useState('')
  const [taskCount, setTaskCount] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const keepRef = useRef<HTMLAnchorElement>(null)

  // Keep it takes the focus once the page has loaded: autoFocus on a link
  // that mounts after the load does not take it (review of #322).
  useEffect(() => {
    if (loaded && !loadError) keepRef.current?.focus()
  }, [loaded, loadError])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      try {
        const [eq, tasks] = await Promise.all([
          equipmentApi.getEquipment({ id: equipmentId }, { signal }),
          taskApi.listTasksByEquipment({ equipmentId, today: apiToday() }, { signal }),
        ])
        if (signal.aborted) return
        setName(toEquipmentRow(eq).name ?? '')
        setTaskCount(tasks.length)
      } catch (err: unknown) {
        if (signal.aborted) return
        setLoadError(equipmentLoadError(err))
      }
      setLoaded(true)
    }
    load()
    return () => controller.abort()
  }, [equipmentId])

  async function onConfirm() {
    if (deleting) return
    setDeleting(true)
    setError(null)
    const failure = await deleteEquipment(equipmentId, equipmentApi)
    if (failure === null) {
      window.location.href = spacePath(slug, '/equipments')
      return
    }
    setError(failure)
    setDeleting(false)
  }

  let content: ReactNode
  if (!loaded) content = <p className="page__empty"><Trans id="Loading...">Loading...</Trans></p>
  else if (loadError) content = <p className="page__empty">{loadError}</p>
  else {
    content = (
      <>
        <h1><Trans id="Delete equipment">Delete equipment</Trans></h1>

        {error && <div className="flash flash--error">{error}</div>}

        <p className="confirm-text">{deleteEquipmentQuestion(name, taskCount)}</p>

        <div className="form__actions form__actions--stack">
          <button className="button button--danger" onClick={onConfirm} disabled={deleting}>
            {deleting ? i18n._('Deleting...') : i18n._('Delete')}
          </button>
          <a href={spacePath(slug, '/equipments/' + equipmentId + '/edit') + DECOMMISSIONED_AT_HASH} className="button button--secondary"><Trans>Set it out of service</Trans></a>
          <a href={backHref} className="button button--secondary" ref={keepRef}><Trans id="Keep it">Keep it</Trans></a>
        </div>
      </>
    )
  }

  return (
    <section className="page">
      {name !== '' && <PageTopBar back={{ href: backHref, label: name }} />}
      {content}
    </section>
  )
}
