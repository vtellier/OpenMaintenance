import { useCallback, useEffect, useRef, useState } from 'react'
import { EquipmentApi, InterventionApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { LoadFailed } from '@/components/LoadFailed'
import { PageLoading } from '@/components/PageLoading'
import { PageTopBar } from '@/components/PageTopBar'
import { Photos } from '@/components/Photos'
import { responseOf } from '@/lib/format'
import { replacedEquipmentIds } from '@/lib/meterReplacement'
import { doneOnText, pastWorkBackHref, pastWorkFacts, pastWorkTitle } from '@/lib/pastWork'
import { toEquipmentRow, toInterventionRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, InterventionRow, TaskRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'

const equipmentApi = new EquipmentApi(apiConfig)
const interventionApi = new InterventionApi(apiConfig)
const taskApi = new TaskApi(apiConfig)

interface PastWorkPageProps {
  slug: string
  interventionId: number
  /** The job's name, when the route read it: the loading title. */
  nameHint?: string | null
}

/**
 * The past-work page `/s/:slug/history/:id` (doc/gui/history.md, "Past-work
 * page"): one intervention, to read — what was done and its Done on line, the
 * comment with its line breaks, the photos with Add a photo, the facts each
 * only when it has a value, and the ways on to the task and the equipment.
 * Edit and Delete on the page belong to the next slice (#324).
 * A job that is gone says "Not here any more"; the route has already moved a
 * job of another of the account's spaces to that space's address.
 */
export function PastWorkPage({ slug, interventionId, nameHint }: PastWorkPageProps) {
  const [intervention, setIntervention] = useState<InterventionRow | null>(null)
  const [equipment, setEquipment] = useState<EquipmentRow | null>(null)
  const [task, setTask] = useState<TaskRow | null>(null)
  // Whether the equipment has an hour-meter replacement: its hour meter then
  // reads with the total, as in the list.
  const [withTotal, setWithTotal] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [gone, setGone] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Two reloads can overlap, and the older one's response can land last. Each
  // reload counts itself, and only the latest one sets state.
  const reloads = useRef(0)

  const reload = useCallback(async (signal?: AbortSignal): Promise<void> => {
    const call = ++reloads.current
    try {
      const raw = await interventionApi.getIntervention({ id: interventionId }, { signal })
      if (signal?.aborted) return
      const inv = toInterventionRow(raw)
      if (inv.equipmentId == null) throw new Error('the intervention names no equipment')
      const equipmentId = inv.equipmentId
      const [eq, invs, taskRaw] = await Promise.all([
        equipmentApi.getEquipment({ id: equipmentId }, { signal }),
        interventionApi.listInterventions({ slug }, { signal }),
        inv.taskId != null ? taskApi.getTask({ id: inv.taskId }, { signal }) : Promise.resolve(null),
      ])
      if (signal?.aborted) return
      if (call !== reloads.current) return
      setIntervention(inv)
      setEquipment(toEquipmentRow(eq))
      setTask(taskRaw !== null ? toTaskRow(taskRaw) : null)
      setWithTotal(replacedEquipmentIds(invs.map(toInterventionRow)).has(equipmentId))
      setLoaded(true)
    } catch (err) {
      if (signal?.aborted || call !== reloads.current) return
      // A job that is gone (404) says so; anything else is a load failure.
      if (responseOf(err)?.status === 404) setGone(true)
      else setLoadError('Could not load the job. Try again.')
      setLoaded(true)
    }
  }, [slug, interventionId])

  useEffect(() => {
    const controller = new AbortController()
    reload(controller.signal)
    return () => {
      controller.abort()
      reloads.current += 1
    }
  }, [reload])

  if (!loaded) return <PageLoading title={nameHint ?? `Job #${interventionId}`} />

  if (gone) {
    return (
      <section className="page">
        <h1>Not here any more</h1>
        <p><a className="button button--main" href={spacePath(slug)}>Go to Home</a></p>
      </section>
    )
  }

  if (loadError !== null || intervention === null || equipment === null || equipment.id == null) {
    return (
      <section className="page">
        <LoadFailed message={loadError ?? 'Could not load the job. Try again.'} onRetry={() => reload()} />
      </section>
    )
  }

  const title = pastWorkTitle(intervention, task?.name)
  const facts = pastWorkFacts(intervention, equipment.name, withTotal)
  const back = pastWorkBackHref(slug, document.referrer, window.location.origin)

  return (
    <section className="page">
      <PageTopBar back={{ href: back, label: 'History' }} />
      <div className="past-work">
        <div>
          <h1>{title}</h1>
          <p className="past-work__done text-muted">{doneOnText(intervention)}</p>
        </div>
        {intervention.comments
          ? <p className="past-work__comment">{intervention.comments}</p>
          : <p className="past-work__comment text-muted">No comment.</p>}
        <Photos owner="intervention" ownerId={interventionId} equipmentId={equipment.id} />
        {facts.length > 0 && (
          <div className="facts">
            {facts.map(f => (
              <div key={f.label} className="facts__row"><span>{f.label}</span>{f.value}</div>
            ))}
          </div>
        )}
        <div className="task-actions">
          {intervention.taskId != null && (
            <a className="button button--secondary" href={spacePath(slug, '/tasks/' + intervention.taskId)}>Open the task</a>
          )}
          <a className="button button--secondary" href={spacePath(slug, '/equipments/' + equipment.id)}>Open {equipment.name}</a>
        </div>
      </div>
    </section>
  )
}
