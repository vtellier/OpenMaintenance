import { useCallback, useEffect, useRef, useState } from 'react'
import { EquipmentApi, InterventionApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { CounterQuestionModal } from '@/components/CounterQuestionModal'
import { DocumentRow } from '@/components/DocumentRow'
import { FullInterventionModal } from '@/components/FullInterventionModal'
import { GiveDatesModal } from '@/components/GiveDatesModal'
import { Icon } from '@/components/icons'
import { LoadFailed } from '@/components/LoadFailed'
import { Message } from '@/components/Message'
import { MoreMenu } from '@/components/MoreMenu'
import { PageLoading } from '@/components/PageLoading'
import { PageTopBar } from '@/components/PageTopBar'
import { PhotoViewer } from '@/components/PhotoViewer'
import { Photos } from '@/components/Photos'
import { ReadingDoubtModal } from '@/components/ReadingDoubtModal'
import { SetAsideFormModal } from '@/components/SetAsideFormModal'
import { TaskFormModal } from '@/components/TaskFormModal'
import { apiToday, formatCalendarDate } from '@/lib/calendar-date'
import { isDecommissioned } from '@/lib/decommissioning'
import { documentViewUrl } from '@/lib/equipmentDocuments'
import { responseOf, formatHours } from '@/lib/format'
import { giveDatesButtonLabel, giveDatesMessage } from '@/lib/giveDates'
import type { InterventionFormSource } from '@/lib/interventionForm'
import { equipmentInterventions, newestFirst } from '@/lib/interventions'
import type { MenuItem } from '@/lib/menuItems'
import { isReplacement } from '@/lib/meterReplacement'
import { photoThumbnailUrl } from '@/lib/photos'
import { isCounterQuestion, stillAsked } from '@/lib/readingDoubt'
import type { ReadingQuestion } from '@/lib/readingDoubt'
import { toEquipmentRow, toFileRow, toInterventionRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, FileRow, InterventionRow, SetAsideRow, TaskRow } from '@/lib/rows'
import {
  BRING_BACK_MESSAGE, SET_ASIDE_MESSAGE, bringBack, saveSetAside, setAsideInputOfRow, setAsideNoteDetail, setAsideNoteTitle,
} from '@/lib/setAside'
import { spacePath } from '@/lib/spaceAddress'
import { deleteTask } from '@/lib/taskForm'
import {
  TASK_LOAD_ERROR, deleteTaskQuestion, descriptionParts, doneHeading, outOfServiceText, taskBackHref, taskBackLabel, taskDeletedHash,
} from '@/lib/taskPage'
import { triggerText } from '@/lib/taskRow'
import { timingText } from '@/lib/timingText'

const taskApi = new TaskApi(apiConfig)
const equipmentApi = new EquipmentApi(apiConfig)
const interventionApi = new InterventionApi(apiConfig)

interface TaskPageProps {
  slug: string
  taskId: number
  /** The task's name, when the route read it: the loading title. */
  nameHint?: string | null
}

/**
 * The task page `/s/:slug/tasks/:id` (doc/gui/tasks.md, "Task page"): the page
 * a task opens to be read — its name and timing in the long form, what to do,
 * its photos, the facts, the equipment's documents and its logged jobs, Back,
 * Edit, and ⋯ with Delete. Set aside, with its note, Bring back and Undo, is
 * here too, and Give the missing dates, the form an incomplete task opens
 * first (doc/gui/tasks.md, "Give the missing dates").
 * A task that is gone says "Not here any more"; the route has already moved a
 * task of another of the account's spaces to that space's address.
 */
export function TaskPage({ slug, taskId, nameHint }: TaskPageProps) {
  const [task, setTask] = useState<TaskRow | null>(null)
  const [equipment, setEquipment] = useState<EquipmentRow | null>(null)
  // The equipment's tasks and interventions: the intervention form names a
  // task from them, and the done list is the task's own interventions.
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [interventions, setInterventions] = useState<InterventionRow[]>([])
  const [documents, setDocuments] = useState<FileRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [gone, setGone] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [editing, setEditing] = useState(false)
  const [settingAside, setSettingAside] = useState(false)
  const [givingDates, setGivingDates] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  // The message of the last change, with what Undo does when there is one.
  const [message, setMessage] = useState<{ text: string, onUndo?: () => void } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  // What the intervention form is open for; null while it is closed.
  const [formSource, setFormSource] = useState<InterventionFormSource | null>(null)
  // The question about the reading a save leaves.
  const [question, setQuestion] = useState<ReadingQuestion | null>(null)
  // The document image open in the viewer.
  const [viewing, setViewing] = useState<FileRow | null>(null)

  // Two reloads can overlap, and the older one's response can land last. Each
  // reload counts itself, and only the latest one sets state.
  const reloads = useRef(0)

  // Resolves to the equipment loaded, or null when the load failed or was
  // aborted. A reload a newer one has overtaken sets nothing.
  const reload = useCallback(async (signal?: AbortSignal): Promise<EquipmentRow | null> => {
    const call = ++reloads.current
    let fresh: EquipmentRow | null = null
    try {
      const raw = await taskApi.getTask({ id: taskId, today: apiToday() }, { signal })
      if (signal?.aborted) return null
      const row = toTaskRow(raw)
      if (row.equipmentId == null) throw new Error('the task names no equipment')
      const equipmentId = row.equipmentId
      const [eq, ts, invs, files] = await Promise.all([
        equipmentApi.getEquipment({ id: equipmentId }, { signal }),
        taskApi.listTasksByEquipment({ equipmentId, today: apiToday() }, { signal }),
        interventionApi.listInterventions({ slug }, { signal }),
        equipmentApi.listEquipmentFiles({ equipmentId }, { signal }),
      ])
      if (signal?.aborted) return null
      fresh = toEquipmentRow(eq)
      if (call !== reloads.current) return fresh
      setTask(row)
      setEquipment(fresh)
      const equipmentTasks = ts.map(toTaskRow)
      setTasks(equipmentTasks)
      setInterventions(equipmentInterventions(invs.map(toInterventionRow), equipmentId, equipmentTasks))
      setDocuments(files.map(toFileRow))
      setLoadError(null)
      setLoaded(true)
      return fresh
    } catch (err) {
      if (signal?.aborted || call !== reloads.current) return null
      // A task that is gone (404) says so; anything else is a load failure.
      if (responseOf(err)?.status === 404) setGone(true)
      else setLoadError(TASK_LOAD_ERROR)
      setLoaded(true)
      return null
    }
  }, [slug, taskId])

  useEffect(() => {
    const controller = new AbortController()
    reload(controller.signal)
    return () => {
      controller.abort()
      reloads.current += 1
    }
  }, [reload])

  // Once a change is saved: reload, then ask about the reading it may have
  // left in doubt, against the reloaded equipment (the one held before, if
  // the reload failed).
  async function reloadAndAsk(before: ReadingQuestion | null) {
    const fresh = (await reload()) ?? equipment
    setQuestion(stillAsked(before, fresh ? [fresh] : []))
  }

  async function onFormSaved(before: ReadingQuestion | null) {
    setFormSource(null)
    await reloadAndAsk(before)
  }

  async function onReadingSet() {
    setQuestion(null)
    await reload()
  }

  async function onDeleteConfirmed(equipmentId: number) {
    if (deleting) return
    setDeleting(true)
    setDeleteError(null)
    const failure = await deleteTask(taskId, taskApi)
    if (failure !== null) {
      setDeleteError(failure)
      setDeleting(false)
      setConfirmingDelete(false)
      return
    }
    // A full page load: the equipment page reads the hash and says so.
    window.location.href = spacePath(slug, '/equipments/' + equipmentId) + taskDeletedHash
  }

  // The task a set-aside change answers, on the page and in the equipment's
  // task list: both update without a reload.
  function applyRow(row: TaskRow) {
    setTask(row)
    setTasks(ts => ts.map(t => (t.id === row.id ? row : t)))
  }

  // Undo of a set-aside change: the values it had before, or brought back
  // when it had none (doc/data-model.md, "Set aside").
  async function restoreSetAside(previous: SetAsideRow | null) {
    setActionError(null)
    const result = previous == null
      ? await bringBack(taskId, taskApi)
      : await saveSetAside(taskId, setAsideInputOfRow(previous), taskApi)
    if (result.task == null) {
      setActionError(result.failure ?? 'Failed to undo')
      return
    }
    applyRow(toTaskRow(result.task))
    setMessage(null)
  }

  async function onBringBack() {
    if (task?.setAside == null) return
    const previous = task.setAside
    setActionError(null)
    const result = await bringBack(taskId, taskApi)
    if (result.task == null) {
      setActionError(result.failure ?? 'Failed to bring the task back')
      return
    }
    applyRow(toTaskRow(result.task))
    setMessage({ text: BRING_BACK_MESSAGE, onUndo: () => { void restoreSetAside(previous) } })
  }

  async function onSetAsideSaved(row: TaskRow, previous: SetAsideRow | null) {
    setSettingAside(false)
    setActionError(null)
    applyRow(row)
    setMessage({ text: SET_ASIDE_MESSAGE, onUndo: () => { void restoreSetAside(previous) } })
  }

  if (!loaded) return <PageLoading title={nameHint ?? `Task #${taskId}`} />

  if (gone) {
    return (
      <section className="page">
        <h1>Not here any more</h1>
        <p><a className="button button--main" href={spacePath(slug)}>Go to Home</a></p>
      </section>
    )
  }

  if (loadError !== null || task === null || equipment === null || task.equipmentId == null || equipment.id == null) {
    return (
      <section className="page">
        <LoadFailed message={loadError ?? TASK_LOAD_ERROR} onRetry={() => reload()} />
      </section>
    )
  }

  const eq = equipment
  const equipmentId = task.equipmentId
  const outOfService = isDecommissioned(eq)
  // A task that may be overdue opens Give the missing dates first, as its main button.
  const mayBeOverdue = !outOfService && task.dueStatus === 'incomplete'
  // The equipment's interventions, and the task's own, newest first.
  const done = newestFirst(interventions.filter(inv => inv.taskId === taskId))
  const totalHours = interventions.some(isReplacement)
  const timing = outOfService ? null : timingText(task, { totalHours })
  const parts = descriptionParts(task.description)
  const equipmentHref = spacePath(slug, '/equipments/' + equipmentId)
  const backHref = taskBackHref(document.referrer, window.location.origin, equipmentHref)

  const menuItems: MenuItem[] = [
    { label: 'Edit', onSelect: () => setEditing(true) },
    { label: 'Delete task', danger: true, onSelect: () => setConfirmingDelete(true) },
  ]

  return (
    <section className="page">
      {deleteError && <div className="flash flash--error" role="alert">{deleteError}</div>}
      {actionError && <div className="flash flash--error" role="alert">{actionError}</div>}
      <PageTopBar back={{ href: backHref, label: taskBackLabel(backHref, equipmentHref, eq.name ?? '') }}>
        <button type="button" className="icon-button" aria-label="Edit" onClick={() => setEditing(true)}>
          <Icon name="edit" />
        </button>
        <MoreMenu label={`More actions for ${task.name ?? ''}`} items={menuItems} />
      </PageTopBar>

      <div className="task-columns">
        <div className="task-main">
          <h1>{task.name}</h1>
          {outOfService
            ? <p className="text-muted">{outOfServiceText(eq.name ?? '')}</p>
            : timing !== null && <p className={`text-${timing.color}`}>{timing.long}</p>}
          {task.setAside != null && (
            <div className="set-aside-note">
              <p className="set-aside-note__title">{setAsideNoteTitle(task.setAside.reason)}</p>
              {setAsideNoteDetail(task.setAside) !== '' && (
                <p className="set-aside-note__detail">{setAsideNoteDetail(task.setAside)}</p>
              )}
              <div className="set-aside-note__actions">
                <button type="button" className="button button--secondary" onClick={() => void onBringBack()}>
                  Bring back
                </button>
                <button type="button" className="button button--secondary" onClick={() => setSettingAside(true)}>
                  Change
                </button>
              </div>
            </div>
          )}
          <div className="task-actions">
            {mayBeOverdue && (
              <button type="button" className="button button--main" onClick={() => setGivingDates(true)}>
                {giveDatesButtonLabel([task])}
              </button>
            )}
            <button
              type="button"
              className={mayBeOverdue ? 'button button--secondary' : 'button button--main'}
              onClick={() => setFormSource({ done: { taskId } })}
            >
              Log work
            </button>
            {!outOfService && task.setAside == null && (
              <button type="button" className="button button--secondary" onClick={() => setSettingAside(true)}>
                Set aside
              </button>
            )}
          </div>
          <section>
            <h2>What to do</h2>
            {parts.length === 0
              ? <p className="task-description text-muted">No description yet.</p>
              : (
                <p className="task-description">
                  {parts.map((part, index) => (part.href !== null
                    ? <a key={index} href={part.href}>{part.text}</a>
                    : part.text))}
                </p>
              )}
            <Photos owner="task" ownerId={taskId} ownerName={task.name ?? ''} equipmentId={equipmentId} />
          </section>
        </div>

        <div className="task-side">
          <div className="facts">
            <div className="facts__row"><span>Maintenance program</span>{triggerText(task)}</div>
            {!outOfService && task.nextDueDate != null && (
              <div className="facts__row">
                <span>{task.kind === 'expiry' ? 'Expires on' : 'Next by date'}</span>
                {formatCalendarDate(task.nextDueDate)}
              </div>
            )}
            {!outOfService && task.nextDueHours != null && (
              <div className="facts__row"><span>Next by hours</span>{formatHours(task.nextDueHours)}{totalHours ? ' total' : ''}</div>
            )}
          </div>

          {documents.length > 0 && (
            <section>
              <h2>Documents</h2>
              <div className="doc-list">
                {documents.map(f => <DocumentRow key={f.name} file={f} onOpen={() => setViewing(f)} />)}
              </div>
            </section>
          )}

          <section>
            <h2>{doneHeading(done.length)}</h2>
            {done.map(inv => (
              <div key={inv.id} className="list-row done-row">
                <span className="list-row__thumb">
                  {inv.photoUrl != null
                    ? <img src={photoThumbnailUrl(inv.photoUrl)} alt="" />
                    : <Icon name="check" />}
                </span>
                <span className="list-row__text">
                  <span className="list-row__title">
                    {formatCalendarDate(inv.date)}{inv.hoursAt != null ? ` at ${formatHours(inv.hoursAt)}` : ''}
                  </span>
                  <span className="list-row__subtitle">{inv.comments || 'No comment'}</span>
                </span>
              </div>
            ))}
          </section>
        </div>
      </div>

      {editing && (
        <TaskFormModal
          slug={slug}
          equipmentId={equipmentId}
          task={task}
          hasIntervention={done.length > 0}
          tracksHours={eq.tracksHours ?? false}
          onClose={() => setEditing(false)}
          onSaved={async () => {
            setEditing(false)
            await reload()
          }}
        />
      )}

      {confirmingDelete && (
        <ConfirmDialog
          title="Delete task"
          text={deleteTaskQuestion(done.length)}
          busy={deleting}
          onKeep={() => setConfirmingDelete(false)}
          onDelete={() => onDeleteConfirmed(equipmentId)}
        />
      )}

      {formSource !== null && (
        <FullInterventionModal
          slug={slug}
          source={formSource}
          equipments={[eq]}
          tasks={tasks}
          interventions={interventions}
          equipmentIdFixed={equipmentId}
          onClose={() => setFormSource(null)}
          onSaved={onFormSaved}
        />
      )}

      {question !== null && (isCounterQuestion(question)
        ? <CounterQuestionModal question={question} onKeep={() => setQuestion(null)} onSet={onReadingSet} />
        : <ReadingDoubtModal slug={slug} doubt={question} onKeep={() => setQuestion(null)} />)}

      {viewing !== null && (
        <PhotoViewer
          images={[{ name: viewing.name, url: documentViewUrl(viewing.url), originalName: viewing.originalName }]}
          index={0}
          onIndexChange={() => {}}
          onClose={() => setViewing(null)}
          menuItems={[{ label: 'Download', href: viewing.url, download: viewing.originalName }]}
        />
      )}

      {settingAside && (
        <SetAsideFormModal
          task={task}
          onClose={() => setSettingAside(false)}
          onSaved={(row, previous) => onSetAsideSaved(row, previous)}
        />
      )}

      {givingDates && (
        <GiveDatesModal
          slug={slug}
          tasks={[task]}
          equipments={[eq]}
          onClose={() => setGivingDates(false)}
          onSaved={async completed => {
            setGivingDates(false)
            setMessage({ text: giveDatesMessage(completed) })
            await reload()
          }}
        />
      )}

      <Message text={message?.text ?? null} onUndo={message?.onUndo} onExpire={() => setMessage(null)} />
    </section>
  )
}
