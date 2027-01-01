import { i18n } from '@lingui/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import { EquipmentApi, InterventionApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { CounterQuestionModal } from '@/components/CounterQuestionModal'
import { DeleteInterventionModal } from '@/components/DeleteInterventionModal'
import { FullInterventionModal } from '@/components/FullInterventionModal'
import { Icon } from '@/components/icons'
import { LoadFailed } from '@/components/LoadFailed'
import { Message } from '@/components/Message'
import { MoreMenu } from '@/components/MoreMenu'
import { PageLoading } from '@/components/PageLoading'
import { PageTopBar } from '@/components/PageTopBar'
import { Photos } from '@/components/Photos'
import { ReadingDoubtModal } from '@/components/ReadingDoubtModal'
import { apiToday } from '@/lib/calendar-date'
import { responseOf } from '@/lib/format'
import type { InterventionFormSource } from '@/lib/interventionForm'
import { interventionTaskLabel } from '@/lib/interventions'
import type { MenuItem } from '@/lib/menuItems'
import { stashMessage } from '@/lib/message'
import { replacedEquipmentIds } from '@/lib/meterReplacement'
import { doneOnText, pastWorkBackHref, pastWorkBackLabel, pastWorkFacts, pastWorkLoadError } from '@/lib/pastWork'
import { isCounterQuestion, stillAsked } from '@/lib/readingDoubt'
import type { ReadingDoubt, ReadingQuestion } from '@/lib/readingDoubt'
import { toEquipmentRow, toInterventionRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, InterventionRow, TaskRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'
import { Trans } from '@lingui/react/macro'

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
 * The top bar holds Edit and the ⋯ menu (Edit, Delete this job): the edit
 * form, the delete and the questions on the reading they leave
 * (doc/gui/interventions.md, "Edit past work", "Delete past work" and
 * "Reading in doubt"). A deleted job leaves the page for Back once any
 * question is answered. A job that is gone says "Not here any more"; the
 * route has already moved a job of another of the account's spaces to that
 * space's address.
 */
export function PastWorkPage({ slug, interventionId, nameHint }: PastWorkPageProps) {
  const [intervention, setIntervention] = useState<InterventionRow | null>(null)
  const [equipment, setEquipment] = useState<EquipmentRow | null>(null)
  const [task, setTask] = useState<TaskRow | null>(null)
  // The space's equipments, tasks and interventions: the edit form's pickers
  // and the questions on the reading read them.
  const [equipments, setEquipments] = useState<EquipmentRow[]>([])
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [interventions, setInterventions] = useState<InterventionRow[]>([])
  // Whether the equipment has an hour-meter replacement: its hour meter then
  // reads with the total, as in the list.
  const [withTotal, setWithTotal] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [gone, setGone] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  // The message of the new look: "Saved." once an edit is saved.
  const [message, setMessage] = useState<string | null>(null)

  // What the intervention form is open for; null while it is closed.
  const [formSource, setFormSource] = useState<InterventionFormSource | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<InterventionRow | null>(null)
  // The question about the reading an edit or a delete leaves.
  const [question, setQuestion] = useState<ReadingQuestion | null>(null)
  // Set when the job was deleted: the page leaves for Back once the question
  // on the reading is answered.
  const [leaveForBack, setLeaveForBack] = useState(false)

  // Two reloads can overlap, and the older one's response can land last. Each
  // reload counts itself, and only the latest one sets state.
  const reloads = useRef(0)

  // Resolves to the equipments loaded, or null when the load failed or was
  // aborted, for stillAsked once a change is saved.
  const reload = useCallback(async (signal?: AbortSignal): Promise<EquipmentRow[] | null> => {
    const call = ++reloads.current
    let fresh: EquipmentRow[] | null = null
    try {
      const raw = await interventionApi.getIntervention({ id: interventionId }, { signal })
      if (signal?.aborted) return null
      const inv = toInterventionRow(raw)
      if (inv.equipmentId == null) throw new Error('the intervention names no equipment')
      const equipmentId = inv.equipmentId
      const [eq, eqs, ts, invs, taskRaw] = await Promise.all([
        equipmentApi.getEquipment({ id: equipmentId }, { signal }),
        equipmentApi.listEquipments({ slug }, { signal }),
        taskApi.listTasks({ slug, today: apiToday() }, { signal }),
        interventionApi.listInterventions({ slug }, { signal }),
        inv.taskId != null ? taskApi.getTask({ id: inv.taskId }, { signal }) : Promise.resolve(null),
      ])
      if (signal?.aborted) return null
      fresh = eqs.map(toEquipmentRow)
      if (call !== reloads.current) return fresh
      setIntervention(inv)
      setEquipment(toEquipmentRow(eq))
      setEquipments(fresh)
      setTasks(ts.map(toTaskRow))
      setInterventions(invs.map(toInterventionRow))
      setTask(taskRaw !== null ? toTaskRow(taskRaw) : null)
      setWithTotal(replacedEquipmentIds(invs.map(toInterventionRow)).has(equipmentId))
      setLoadError(null)
      setLoaded(true)
    } catch (err) {
      if (signal?.aborted || call !== reloads.current) return null
      // A job that is gone (404) says so; anything else is a load failure.
      if (responseOf(err)?.status === 404) setGone(true)
      else setLoadError(pastWorkLoadError())
      setLoaded(true)
    }
    return fresh
  }, [slug, interventionId])

  useEffect(() => {
    const controller = new AbortController()
    reload(controller.signal)
    return () => {
      controller.abort()
      reloads.current += 1
    }
  }, [reload])

  // Where Back leads, and where a deleted job leaves to: the page the job was
  // opened from when that was in the app, History otherwise.
  const back = pastWorkBackHref(slug, document.referrer, window.location.origin)

  // Once the edit is saved: reload the page on the edited job, say so, then
  // ask about the reading it may have left in doubt, against the reloaded
  // equipments (the ones held before, if the reload failed).
  async function onFormSaved(before: ReadingQuestion | null) {
    setFormSource(null)
    const fresh = await reload()
    if (fresh !== null) setMessage(i18n._('Saved.'))
    setQuestion(stillAsked(before, fresh ?? equipments))
  }

  // The equipments alone, once a delete is saved: the job is gone, so the
  // page does not reload it — it leaves for Back once any question is answered.
  async function reloadEquipments(): Promise<EquipmentRow[] | null> {
    try {
      return (await equipmentApi.listEquipments({ slug })).map(toEquipmentRow)
    } catch {
      return null
    }
  }

  // A deleted job leaves the page for Back once any question on the reading
  // is answered. The leave is a full page load, which loses the state, so the
  // message is stashed for the page landed on to show.
  function leaveDeleted() {
    stashMessage(i18n._('Job deleted.'))
    window.location.href = back
  }

  async function onDeleted(doubt: ReadingDoubt | null) {
    setDeleteTarget(null)
    const asked = stillAsked(doubt, (await reloadEquipments()) ?? equipments)
    if (asked != null) {
      setQuestion(asked)
      setLeaveForBack(true)
    } else {
      leaveDeleted()
    }
  }

  function onQuestionKeep() {
    setQuestion(null)
    if (leaveForBack) {
      setLeaveForBack(false)
      leaveDeleted()
    }
  }

  async function onReadingSet() {
    setQuestion(null)
    if (leaveForBack) {
      setLeaveForBack(false)
      leaveDeleted()
      return
    }
    await reload()
  }

  if (!loaded) return <PageLoading title={nameHint ?? i18n._('Job #{id}', { id: interventionId })} />

  if (gone) {
    return (
      <section className="page">
        <h1><Trans>Not here any more</Trans></h1>
        <p><a className="button button--main" href={spacePath(slug)}><Trans>Go to Home</Trans></a></p>
      </section>
    )
  }

  if (loadError !== null || intervention === null || equipment === null || equipment.id == null) {
    return (
      <section className="page">
        <LoadFailed message={loadError ?? pastWorkLoadError()} onRetry={() => reload()} />
      </section>
    )
  }

  const title = interventionTaskLabel(intervention, tasks)
  // Back names where it leads: the task's name on its task page, the
  // equipment's on its page, the section's otherwise.
  const backLabel = pastWorkBackLabel(
    back,
    intervention.taskId != null ? spacePath(slug, '/tasks/' + intervention.taskId) : null,
    task?.name ?? null,
    spacePath(slug, '/equipments/' + equipment.id),
    equipment.name ?? '',
  )
  const facts = pastWorkFacts(intervention, equipment.name, withTotal)
  const menuItems: MenuItem[] = [
    { label: i18n._('Edit'), onSelect: () => setFormSource({ edit: intervention }) },
    { label: i18n._('Delete this job'), danger: true, onSelect: () => setDeleteTarget(intervention) },
  ]

  return (
    <section className="page">
      <PageTopBar back={{ href: back, label: backLabel }}>
        <button type="button" className="icon-button" aria-label={i18n._('Edit')} onClick={() => setFormSource({ edit: intervention })}>
          <Icon name="edit" />
        </button>
        <MoreMenu label={i18n._('More actions for {name}', { name: title })} items={menuItems} />
      </PageTopBar>
      <div className="past-work">
        <div>
          <h1>{title}</h1>
          <p className="past-work__done text-muted">{doneOnText(intervention)}</p>
        </div>
        {intervention.comments
          ? <p className="past-work__comment">{intervention.comments}</p>
          : <p className="past-work__comment text-muted"><Trans>No comment.</Trans></p>}
        <Photos
          owner="intervention"
          ownerId={interventionId}
          ownerName={intervention.taskId != null ? (task?.name ?? '') : (intervention.exceptionalLabel ?? '').trim()}
          equipmentId={equipment.id}
        />
        {facts.length > 0 && (
          <div className="facts">
            {facts.map(f => (
              <div key={f.label} className="facts__row"><span className="facts__label">{f.label}</span>{f.value}</div>
            ))}
          </div>
        )}
        <div className="task-actions">
          {intervention.taskId != null && (
            <a className="button button--secondary" href={spacePath(slug, '/tasks/' + intervention.taskId)}><Trans>Open the task</Trans></a>
          )}
          <a className="button button--secondary button--named" href={spacePath(slug, '/equipments/' + equipment.id)}><Trans>Open {equipment.name}</Trans></a>
        </div>
      </div>

      {formSource && (
        <FullInterventionModal
          slug={slug}
          source={formSource}
          equipments={equipments}
          tasks={tasks}
          interventions={interventions}
          onClose={() => setFormSource(null)}
          onSaved={onFormSaved}
        />
      )}
      {deleteTarget && (
        <DeleteInterventionModal
          intervention={deleteTarget}
          context={{ equipments, tasks, interventions }}
          onCancel={() => setDeleteTarget(null)}
          onDeleted={onDeleted}
        />
      )}
      {question && (isCounterQuestion(question)
        ? <CounterQuestionModal question={question} onKeep={onQuestionKeep} onSet={onReadingSet} />
        : <ReadingDoubtModal slug={slug} doubt={question} onKeep={onQuestionKeep} />)}
      <Message text={message} onExpire={() => setMessage(null)} />
    </section>
  )
}
