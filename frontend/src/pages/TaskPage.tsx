import { i18n } from '@lingui/core'
import { t } from '@lingui/core/macro'
import { useCallback, useEffect, useRef, useState } from 'react'
import { EquipmentApi, InterventionApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { DocumentRow } from '@/components/DocumentRow'
import { FormDialog } from '@/components/FormDialog'
import { Icon } from '@/components/icons'
import { LoadFailed } from '@/components/LoadFailed'
import { Message } from '@/components/Message'
import { MoreMenu } from '@/components/MoreMenu'
import { PageLoading } from '@/components/PageLoading'
import { PageTopBar } from '@/components/PageTopBar'
import { PhotoCount } from '@/components/PhotoCount'
import { PhotoViewer } from '@/components/PhotoViewer'
import { Photos } from '@/components/Photos'
import { TaskFormModal } from '@/components/TaskFormModal'
import { useSetAsideActions } from '@/hooks/useSetAsideActions'
import { apiToday, today } from '@/lib/calendar-date'
import { formatCalendarDate } from '@/lib/locale'
import { isDecommissioned } from '@/lib/decommissioning'
import { documentViewUrl } from '@/lib/equipmentDocuments'
import { responseOf } from '@/lib/format'
import {
  asksMeterNow, atHoursLacksDate, atHoursNeedsDate, canSaveGiveDates, completedTasks, giveDatesButtonLabel, giveDatesHint,
  giveDatesMessage, giveDatesTitle, neverDoneHref, neverDoneLabel, neverDoneLinkText, newGiveDatesForm, saveGivenDates, taskDateFields,
} from '@/lib/giveDates'
import type { FilledValue, GiveDatesApi, GiveDatesFailure, GiveDatesValues } from '@/lib/giveDates'
import { equipmentInterventions, newestFirst, taskInterventions } from '@/lib/interventions'
import { keepOnlyFailed } from '@/lib/keepOnlyFailed'
import { logWorkHref } from '@/lib/logWorkStep1'
import { mayBeOverdue } from '@/lib/mayBeOverdue'
import type { MenuItem } from '@/lib/menuItems'
import { backHref } from '@/lib/navigation'
import { pastWorkHref } from '@/lib/pastWork'
import { photoThumbnailUrl } from '@/lib/photos'
import { toEquipmentRow, toFileRow, toInterventionRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, FileRow, InterventionRow, SetAsideRow, TaskRow } from '@/lib/rows'
import {
  SET_ASIDE_REASONS, canSaveSetAside, firstReturnDate, newSetAsideForm, reasonLabel, saveSetAside, setAsideFormOf, setAsideLead,
  setAsideNoteDetail, setAsideNoteError, setAsideNoteTitle, toSetAsideInput,
} from '@/lib/setAside'
import type { SetAsideFormValues } from '@/lib/setAside'
import { spacePath } from '@/lib/spaceAddress'
import { deleteTask } from '@/lib/taskForm'
import {
  deleteTaskQuestion, descriptionParts, doneHeading, doneRowSubtitle, doneRowTitle, nextDateLabel, outOfServiceText, readsTotalHours,
  taskBackLabel, taskDeletedHash, taskLoadError, taskPageTiming,
} from '@/lib/taskPage'
import { triggerText } from '@/lib/taskRow'
import { atHours } from '@/lib/timingText'
import { Trans } from '@lingui/react/macro'

const taskApi = new TaskApi(apiConfig)
const equipmentApi = new EquipmentApi(apiConfig)
const interventionApi = new InterventionApi(apiConfig)

const giveDatesApi: GiveDatesApi = {
  createIntervention: req => interventionApi.createIntervention(req),
  updateTask: req => taskApi.updateTask(req),
  updateEquipmentHours: req => equipmentApi.updateEquipmentHours(req),
}

interface SetAsideFormModalProps {
  /** The task to set aside, or to change the set-aside of (the note's Change). */
  task: TaskRow
  onClose: () => void
  /**
   * Called once saved, with the task the API answers and the set-aside it had
   * before (null when it had none): the page shows the note and the message
   * with Undo, which sends the previous values back.
   */
  onSaved: (task: TaskRow, previous: SetAsideRow | null) => void | Promise<void>
}

/**
 * The Set aside form (doc/gui/tasks.md, "Set aside"): what the task needs
 * first, who or what, and when to bring it back. Opened on a task already set
 * aside, it is prefilled. Its state is its own, dropped when it closes. It
 * saves through saveSetAside and stays open with the reason when the save
 * fails.
 */
function SetAsideFormModal({ task, onClose, onSaved }: SetAsideFormModalProps) {
  const previous = task.setAside ?? null
  const [initialForm] = useState<SetAsideFormValues>(() => (previous ? setAsideFormOf(previous) : newSetAsideForm()))
  const [form, setForm] = useState<SetAsideFormValues>(initialForm)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const set = (fields: Partial<SetAsideFormValues>) => setForm({ ...form, ...fields })
  const now = today()
  const noteError = setAsideNoteError(form)

  async function onSave() {
    if (saving || task.id == null || !canSaveSetAside(form, now)) return
    setSaving(true)
    setError(null)
    const result = await saveSetAside(task.id, toSetAsideInput(form), taskApi)
    if (result.task == null) {
      setError(result.failure ?? i18n._('Failed to set the task aside'))
      setSaving(false)
      return
    }
    await onSaved(toTaskRow(result.task), previous)
  }

  return (
    <FormDialog
      title={t`Set aside`}
      initialValues={initialForm}
      values={form}
      saveLabel={i18n._('Save')}
      saveDisabled={!canSaveSetAside(form, now)}
      onSave={onSave}
      saving={saving}
      onClose={onClose}
    >
      <p className="form-field__hint">{setAsideLead(task.name ?? '')}</p>
      {error && <div className="flash flash--error">{error}</div>}
      <fieldset className="form-field form-field--choices">
        <legend className="form-field__label">{i18n._('What does it need first?')}</legend>
        {SET_ASIDE_REASONS.map(reason => (
          <label key={reason} className="form-field__checkbox-label">
            <input type="radio" name="set-aside-reason" value={reason} checked={form.reason === reason} onChange={() => set({ reason })} /> {reasonLabel(reason)}
          </label>
        ))}
      </fieldset>
      <div className="form-field">
        <label className="form-field__label" htmlFor="set-aside-note">{i18n._('Who or what')}</label>
        <input
          id="set-aside-note"
          maxLength={100}
          placeholder={i18n._('Optional, such as Rigger or Spring haul-out')}
          value={form.note}
          onChange={e => set({ note: e.target.value })}
          aria-invalid={noteError ? 'true' : undefined}
          aria-describedby={noteError ? 'set-aside-note-error' : undefined}
        />
        {noteError && <p className="form-field__error" id="set-aside-note-error">{noteError}</p>}
      </div>
      <div className="form-field">
        <label className="form-field__label" htmlFor="set-aside-until">{i18n._('Bring it back on')}</label>
        <input
          id="set-aside-until"
          type="date"
          min={firstReturnDate(now)}
          value={form.until}
          onChange={e => set({ until: e.target.value })}
        />
        <p className="form-field__hint">{i18n._('Without a date, it stays there until you bring it back.')}</p>
      </div>
    </FormDialog>
  )
}

interface GiveDatesModalProps {
  slug: string
  /** The incomplete tasks the form is opened with: one from a task page, all of the space's from Home. */
  tasks: TaskRow[]
  /** Their equipments, for the fields that depend on the hour-meter and the reading. */
  equipments: EquipmentRow[]
  onClose: () => void
  /**
   * Called once every given value is saved, with how many tasks became
   * complete over the form's saves: the page closes the form, shows the
   * message and reloads.
   */
  onSaved: (completed: number) => void | Promise<void>
}

/**
 * The Give the missing dates form (doc/gui/tasks.md, "Give the missing
 * dates"): one form for every incomplete task it is opened with, each value
 * saved on its own. Its state is its own, dropped when it closes. A refused
 * value keeps the form open with the server's reason beside it, and the
 * others are saved.
 */
function GiveDatesModal({ slug, tasks, equipments, onClose, onSaved }: GiveDatesModalProps) {
  const [form, setForm] = useState<GiveDatesValues>(() => newGiveDatesForm())
  const [saving, setSaving] = useState(false)
  const [failures, setFailures] = useState<GiveDatesFailure[]>([])
  // The values saved over the form's saves, to count the tasks that became complete.
  const [filled, setFilled] = useState<FilledValue[]>([])

  const now = today()
  const title = giveDatesTitle(tasks)
  const several = tasks.length > 1
  const meterEquipments = equipments.filter(eq => eq.id != null && asksMeterNow(tasks, eq.id))
  const severalMeters = meterEquipments.length > 1

  const setLastDone = (taskId: number, value: string) => setForm(f => ({ ...f, lastDone: { ...f.lastDone, [taskId]: value } }))
  const setAtHours = (taskId: number, value: string) => setForm(f => ({ ...f, atHours: { ...f.atHours, [taskId]: value } }))
  const setExpiryDate = (taskId: number, value: string) => setForm(f => ({ ...f, expiryDate: { ...f.expiryDate, [taskId]: value } }))
  const setMeterNow = (equipmentId: number, value: string) => setForm(f => ({ ...f, meterNow: { ...f.meterNow, [equipmentId]: value } }))

  const taskFailure = (taskId: number) => failures.find(f => f.kind === 'task' && f.taskId === taskId)?.reason
  const equipmentFailure = (equipmentId: number) => failures.find(f => f.kind === 'equipment' && f.equipmentId === equipmentId)?.reason

  async function onSave() {
    if (saving || !canSaveGiveDates(form, tasks, equipments, now)) return
    setSaving(true)
    setFailures([])
    const result = await saveGivenDates(form, tasks, equipments, slug, giveDatesApi)
    const all = [...filled, ...result.filled]
    if (result.failures.length === 0) {
      await onSaved(completedTasks(tasks, all))
      return
    }
    setFilled(all)
    setFailures(result.failures)
    // The values saved are cleared, so a second Save does not save them
    // again. What is left was refused: it differs from the empty form, so
    // closing still asks.
    const failedTasks = new Set(result.failures.filter(f => f.kind === 'task').map(f => f.taskId))
    const failedEquipments = new Set(result.failures.filter(f => f.kind === 'equipment').map(f => f.equipmentId))
    const kept = keepOnlyFailed(form, {
      lastDone: failedTasks, atHours: failedTasks, expiryDate: failedTasks, meterNow: failedEquipments,
    })
    setForm(kept)
    setSaving(false)
  }

  // Closing after a partly refused save reports what was saved and reloads
  // the page, as a save that went through does; with nothing saved yet, the
  // form simply closes.
  function dismiss() {
    if (filled.length === 0) {
      onClose()
      return
    }
    void onSaved(completedTasks(tasks, filled))
  }

  return (
    <FormDialog
      title={title}
      initialValues={newGiveDatesForm()}
      values={form}
      saveLabel={i18n._('Save')}
      saveDisabled={!canSaveGiveDates(form, tasks, equipments, now)}
      onSave={onSave}
      saving={saving}
      onClose={dismiss}
    >
      <p className="form-field__hint">{giveDatesHint()}</p>
      {tasks.map(task => {
        if (task.id == null) return null
        const taskId = task.id
        const eq = equipments.find(e => e.id === task.equipmentId)
        const fields = taskDateFields(task, eq)
        const failure = taskFailure(taskId)
        return (
          <div key={taskId}>
            {several && (
              <>
                <h3>{task.name}</h3>
                <p className="form-field__hint">{eq?.name}</p>
              </>
            )}
            {failure && <div className="flash flash--error">{failure}</div>}
            {fields.lastDone && task.equipmentId != null && (
              <div className="form-field">
                <label className="form-field__label" htmlFor={`last-done-${taskId}`}>{i18n._('Last done')}</label>
                <input
                  id={`last-done-${taskId}`}
                  type="date"
                  max={now}
                  value={form.lastDone[taskId] ?? ''}
                  onChange={e => setLastDone(taskId, e.target.value)}
                />
                <p className="form-field__hint">
                  {neverDoneLabel()}{' '}
                  <a href={neverDoneHref(slug, task.equipmentId)}>{neverDoneLinkText()}</a>
                </p>
              </div>
            )}
            {fields.atHours && (
              <div className="form-field">
                <label className="form-field__label" htmlFor={`at-hours-${taskId}`}>{i18n._('At how many hours')}</label>
                <input
                  id={`at-hours-${taskId}`}
                  type="number"
                  min={0}
                  step="any"
                  value={form.atHours[taskId] ?? ''}
                  onChange={e => setAtHours(taskId, e.target.value)}
                />
                {atHoursLacksDate(form, taskId) && <p className="form-field__error">{atHoursNeedsDate()}</p>}
              </div>
            )}
            {fields.expiryDate && (
              <div className="form-field">
                <label className="form-field__label" htmlFor={`expiry-date-${taskId}`}>{i18n._('Expiry date printed on it')}</label>
                <input
                  id={`expiry-date-${taskId}`}
                  type="date"
                  value={form.expiryDate[taskId] ?? ''}
                  onChange={e => setExpiryDate(taskId, e.target.value)}
                />
              </div>
            )}
          </div>
        )
      })}
      {meterEquipments.map(eq => {
        if (eq.id == null) return null
        const equipmentId = eq.id
        const failure = equipmentFailure(equipmentId)
        return (
          <div className="form-field" key={equipmentId}>
            <label className="form-field__label" htmlFor={`meter-now-${equipmentId}`}>
              {severalMeters ? i18n._('Hour meter now ({name})', { name: eq.name ?? '' }) : i18n._('Hour meter now')}
            </label>
            <input
              id={`meter-now-${equipmentId}`}
              type="number"
              min={0}
              step="any"
              value={form.meterNow[equipmentId] ?? ''}
              onChange={e => setMeterNow(equipmentId, e.target.value)}
            />
            {failure && <div className="flash flash--error">{failure}</div>}
          </div>
        )
      })}
    </FormDialog>
  )
}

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
  // The equipment's interventions: the done list is the task's own.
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
      setInterventions(equipmentInterventions(invs.map(toInterventionRow), equipmentId, equipmentTasks))
      setDocuments(files.map(toFileRow))
      setLoadError(null)
      setLoaded(true)
      return fresh
    } catch (err) {
      if (signal?.aborted || call !== reloads.current) return null
      // A task that is gone (404) says so; anything else is a load failure.
      if (responseOf(err)?.status === 404) setGone(true)
      else setLoadError(taskLoadError())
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

  // The task a set-aside change answers, on the page, without a reload.
  function applyRow(row: TaskRow) {
    setTask(row)
  }

  // Bring back, Undo and their message, shared with the Can't do yet page.
  const { message, actionError, onBringBack, onSetAsideSaved, showMessage, clearMessage } = useSetAsideActions(applyRow)

  if (!loaded) return <PageLoading title={nameHint ?? i18n._('Task #{id}', { id: taskId })} />

  if (gone) {
    return (
      <section className="page">
        <h1><Trans>Not here any more</Trans></h1>
        <p><a className="button button--main" href={spacePath(slug)}><Trans>Go to Home</Trans></a></p>
      </section>
    )
  }

  if (loadError !== null || task === null || equipment === null || task.equipmentId == null || equipment.id == null) {
    return (
      <section className="page">
        <LoadFailed message={loadError ?? taskLoadError()} onRetry={() => reload()} />
      </section>
    )
  }

  const eq = equipment
  const equipmentId = task.equipmentId
  const outOfService = isDecommissioned(eq)
  // A task that may be overdue opens Give the missing dates first, as its main button.
  const giveDatesFirst = mayBeOverdue(task, outOfService)
  // The task's own interventions, newest first.
  const done = newestFirst(taskInterventions(interventions, taskId))
  const totalHours = readsTotalHours(interventions)
  const timing = taskPageTiming(task, totalHours, outOfService)
  const parts = descriptionParts(task.description)
  const equipmentHref = spacePath(slug, '/equipments/' + equipmentId)
  const back = backHref(document.referrer, window.location.origin, equipmentHref)

  const menuItems: MenuItem[] = [
    { label: i18n._('Edit'), onSelect: () => setEditing(true) },
    { label: i18n._('Delete task'), danger: true, onSelect: () => setConfirmingDelete(true) },
  ]

  return (
    <section className="page">
      {deleteError && <div className="flash flash--error" role="alert">{deleteError}</div>}
      {actionError && <div className="flash flash--error" role="alert">{actionError}</div>}
      <PageTopBar back={{ href: back, label: taskBackLabel(back, equipmentHref, eq.name ?? '') }}>
        <button type="button" className="icon-button" aria-label={i18n._('Edit')} onClick={() => setEditing(true)}>
          <Icon name="edit" />
        </button>
        <MoreMenu label={i18n._('More actions for {name}', { name: task.name ?? '' })} items={menuItems} />
      </PageTopBar>

      <div className="task-columns">
        <div className="task-main">
          <div className="task-head">
            <h1>{task.name}</h1>
            {outOfService
              ? <p className="text-muted">{outOfServiceText(eq.name ?? '')}</p>
              : timing !== null && <p className={`task-timing text-${timing.color}`}>{timing.long}</p>}
          </div>
          {task.setAside != null && (
            <div className={'set-aside-note set-aside-note--' + task.setAside.reason}>
              <p className="set-aside-note__title">{setAsideNoteTitle(task.setAside.reason)}</p>
              {setAsideNoteDetail(task.setAside) !== '' && (
                <p className="set-aside-note__detail">{setAsideNoteDetail(task.setAside)}</p>
              )}
              <div className="set-aside-note__actions">
                <button type="button" className="button button--secondary" onClick={() => void onBringBack(task)}>
                  <Trans>Bring back</Trans>
                </button>
                <button type="button" className="button button--secondary" onClick={() => setSettingAside(true)}>
                  <Trans id="Change">Change</Trans>
                </button>
              </div>
            </div>
          )}
          <div className="task-actions">
            {giveDatesFirst && (
              <button type="button" className="button button--main" onClick={() => setGivingDates(true)}>
                {giveDatesButtonLabel([task])}
              </button>
            )}
            <a
              className={giveDatesFirst ? 'button button--secondary' : 'button button--main'}
              href={logWorkHref(slug, { taskId, equipmentId: null })}
            >
              <Trans id="Log work">Log work</Trans>
            </a>
            {!outOfService && task.setAside == null && (
              <button type="button" className="button button--secondary" onClick={() => setSettingAside(true)}>
                <Trans>Set aside</Trans>
              </button>
            )}
          </div>
          <section>
            <h2><Trans>What to do</Trans></h2>
            {parts.length === 0
              ? <p className="task-description text-muted"><Trans>No description yet.</Trans></p>
              : (
                <p className="task-description">
                  {parts.map(part => (part.href !== null
                    ? <a key={part.start} href={part.href}>{part.text}</a>
                    : part.text))}
                </p>
              )}
            <Photos owner="task" ownerId={taskId} ownerName={task.name ?? ''} equipmentId={equipmentId} />
          </section>
        </div>

        <div className="task-side">
          <div className="facts">
            <div className="facts__row"><span><Trans>Maintenance program</Trans></span>{triggerText(task)}</div>
            {!outOfService && task.nextDueDate != null && (
              <div className="facts__row">
                <span>{nextDateLabel(task.kind)}</span>
                {formatCalendarDate(task.nextDueDate)}
              </div>
            )}
            {!outOfService && task.nextDueHours != null && (
              <div className="facts__row"><span><Trans>Next by hours</Trans></span>{atHours(task.nextDueHours, totalHours)}</div>
            )}
          </div>

          {documents.length > 0 && (
            <section>
              <h2><Trans id="Documents">Documents</Trans></h2>
              <div className="doc-list">
                {documents.map(f => <DocumentRow key={f.name} file={f} onOpen={() => setViewing(f)} />)}
              </div>
            </section>
          )}

          <section>
            <h2>{doneHeading(done.length)}</h2>
            {done.map(inv => (
              <a key={inv.id} className="list-row done-row" href={pastWorkHref(slug, inv.id!)}>
                <span className="list-row__thumb">
                  {inv.photoUrl != null
                    ? <img src={photoThumbnailUrl(inv.photoUrl, 'small')} alt="" />
                    : <Icon name="check" />}
                  <PhotoCount count={inv.photoCount} />
                </span>
                <span className="list-row__text">
                  <span className="list-row__title">
                    {doneRowTitle(inv)}
                  </span>
                  <span className="list-row__subtitle">{doneRowSubtitle(inv)}</span>
                </span>
              </a>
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
          title={i18n._('Delete task')}
          text={deleteTaskQuestion(done.length)}
          busy={deleting}
          onKeep={() => setConfirmingDelete(false)}
          onDelete={() => onDeleteConfirmed(equipmentId)}
        />
      )}

      {viewing !== null && (
        <PhotoViewer
          images={[{ name: viewing.name, url: documentViewUrl(viewing.url), originalName: viewing.originalName }]}
          index={0}
          onIndexChange={() => {}}
          onClose={() => setViewing(null)}
          menuItems={[{ label: i18n._('Download'), href: viewing.url, download: viewing.originalName }]}
        />
      )}

      {settingAside && (
        <SetAsideFormModal
          task={task}
          onClose={() => setSettingAside(false)}
          onSaved={(row, previous) => {
            setSettingAside(false)
            onSetAsideSaved(taskId, row, previous)
          }}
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
            showMessage(giveDatesMessage(completed))
            await reload()
          }}
        />
      )}

      <Message text={message?.text ?? null} onUndo={message?.onUndo} onExpire={clearMessage} />
    </section>
  )
}
