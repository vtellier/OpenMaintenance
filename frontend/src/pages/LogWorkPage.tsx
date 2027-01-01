import { i18n } from '@lingui/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { EquipmentApi, InterventionApi, TaskApi } from '@generated/api'
import type { Intervention } from '@generated/api/models/Intervention'
import type { InterventionUndo } from '@generated/api/models/InterventionUndo'
import { apiConfig, saveStepConfig } from '@/api/config'
import { LeaveWithoutSaving } from '@/components/LeaveWithoutSaving'
import { LoadFailed } from '@/components/LoadFailed'
import { LogWorkStep2 } from '@/components/LogWorkStep2'
import { PageLoading } from '@/components/PageLoading'
import { useDialogFocus } from '@/hooks/useDialogFocus'
import { useEscapeToClose } from '@/hooks/useEscapeToClose'
import { useLeaveGuard } from '@/hooks/useLeaveGuard'
import { apiToday } from '@/lib/calendar-date'
import { isDecommissioned } from '@/lib/decommissioning'
import { byName } from '@/lib/equipmentGroups'
import { equipmentChoices } from '@/lib/interventionForm'
import { logWorkUnsaved } from '@/lib/logWorkLeave'
import type { LogWorkDraft } from '@/lib/logWorkLeave'
import { droppedPhotoUrls } from '@/lib/logWorkPhotos'
import {
  continueLabel, jobCount, logWorkEntry, logWorkLoadError, logWorkSections,
} from '@/lib/logWorkStep1'
import { canSaveDetails, expiryTasksOf, initialDetailsValues, step2Jobs } from '@/lib/logWorkStep2'
import type { LogWorkDetailsValues } from '@/lib/logWorkStep2'
import {
  batchInputOf, doneDestination, photoFailureReasons, photoFailureText, randomUploadKey, readingFieldsOf, resultTitle, saveBatch, sendPhotos,
} from '@/lib/logWorkSave'
import type { PendingPhoto, PickedPhoto } from '@/lib/logWorkSave'
import { changedNotes, checkReadings, withReadings } from '@/lib/readingChanged'
import { resultLines, undoBatch } from '@/lib/logWorkResult'
import type { ResultLine } from '@/lib/logWorkResult'
import { toEquipmentRow, toInterventionRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, InterventionRow, TaskRow } from '@/lib/rows'
import { timingText } from '@/lib/timingText'
import { Trans } from '@lingui/react/macro'

const taskApi = new TaskApi(apiConfig)
const equipmentApi = new EquipmentApi(apiConfig)
const interventionApi = new InterventionApi(apiConfig)
// What a save reads is a step of it: a 401 fails the read, as it fails a
// write, instead of leaving the page. The hour-meter readings read again
// before the save, the reload after a save or an undo, and the photos' files
// Try again lists.
const stepTaskApi = new TaskApi(saveStepConfig)
const stepEquipmentApi = new EquipmentApi(saveStepConfig)
const stepInterventionApi = new InterventionApi(saveStepConfig)

/**
 * The Log work page `/s/:slug/log`, step 1, choose the jobs
 * (doc/gui/interventions.md, "Step 1: choose the jobs"): the space's tasks to
 * tick, by section — Overdue, Can't do yet, Everything else, and Out of
 * service folded — in urgency order, each with its equipment and its timing
 * text; a filter by task or equipment name that never unticks; a one-off
 * repair with the equipment it was on; and the Continue button, always in
 * view, whose count is the ticked tasks plus the one-off repair.
 *
 * The three ways in are read from the address once ("Where it opens from"):
 * nothing ticked, `?task=12` ticked and opened at step 2, and `?equipment=4`,
 * whose tasks step 1 shows to the exclusion of the others — its Out of
 * service section unfolded when it is decommissioned, and the one-off's On
 * preset to it. The page holds both steps' state, so Add or remove jobs and
 * Continue lose nothing, and the save's state: the photos picked, the
 * refusal, the note of a reading that changed elsewhere, and the result of a saved batch (doc/gui/interventions.md,
 * "Saving"), with its lines and its Undo (doc/gui/interventions.md,
 * "The result" and "Undo").
 * Leaving with something filled in asks first: a navigation link gets the
 * "Leave without saving?" question, and Back, reload and a closed tab get
 * the browser's own asking. So does leaving the result while photos are
 * missing, by Done or Escape too.
 */
export function LogWorkPage({ slug }: { slug: string }) {
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [equipments, setEquipments] = useState<EquipmentRow[]>([])
  const [interventions, setInterventions] = useState<InterventionRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  // The way in, read once from the address.
  const [entry] = useState(() => logWorkEntry(window.location.search))
  // What the page opened with, to tell what the user filled in since (the
  // leave guard below): the ticks and the details an address presets are not
  // the user's doing.
  const [initialTicked] = useState<ReadonlySet<number>>(() => new Set(entry.taskId === null ? [] : [entry.taskId]))
  const [initialDetails] = useState<LogWorkDetailsValues>(() => initialDetailsValues())
  // A task page or a Home card opens at step 2; the rest opens at step 1.
  const [step, setStep] = useState<1 | 2>(() => (entry.taskId === null ? 1 : 2))
  const [ticked, setTicked] = useState<ReadonlySet<number>>(initialTicked)
  const [filter, setFilter] = useState('')
  const [oneOffText, setOneOffText] = useState('')
  const [oneOffEquipmentId, setOneOffEquipmentId] = useState<number | null>(null)
  const [outOfServiceOpen, setOutOfServiceOpen] = useState(false)
  // Step 2's form, held here so that going back to step 1 loses nothing.
  const [details, setDetails] = useState<LogWorkDetailsValues>(initialDetails)
  // The photos picked on step 2, kept here so that going back loses nothing.
  const [photos, setPhotos] = useState<PickedPhoto[]>([])
  const [saving, setSaving] = useState(false)
  // The last refusal: the server's reason, and the refused job's place when the answer names it.
  const [refusal, setRefusal] = useState<{ index: number | null, reason: string } | null>(null)
  // The notes under the hour-meter fields whose reading changed elsewhere, by equipment.
  const [readingNotes, setReadingNotes] = useState<Record<number, string>>({})
  // The result of a saved batch, until Done leaves the page.
  const [result, setResult] = useState<{
    count: number
    interventions: Intervention[]
    undo: InterventionUndo
    photoFailures: PendingPhoto[]
  } | null>(null)
  const [retrying, setRetrying] = useState(false)
  // The undo of the result, running, and its refusal when something changed since.
  const [undoing, setUndoing] = useState(false)
  const [undoRefusal, setUndoRefusal] = useState<string | null>(null)

  // Two reloads can overlap, and the older one's response can land last. Each
  // reload counts itself, and only the latest one sets state.
  const reloads = useRef(0)
  // The equipment an equipment page opens with is applied once, at the load:
  // its Out of service section unfolds, so its tasks show.
  const entryEquipmentApplied = useRef(false)
  // The way in is checked against the loaded tasks once: a `?task=` address
  // that names a gone task falls back to step 1, where it counts for nothing.
  const entryStepChecked = useRef(false)

  const reload = useCallback(async (signal?: AbortSignal) => {
    const call = ++reloads.current
    try {
      const [rawTasks, rawEquipments, rawInterventions] = await Promise.all([
        taskApi.listTasks({ slug, today: apiToday() }, { signal }),
        equipmentApi.listEquipments({ slug }, { signal }),
        interventionApi.listInterventions({ slug }, { signal }),
      ])
      if (signal?.aborted || call !== reloads.current) return
      const loadedEquipments = rawEquipments.map(toEquipmentRow)
      setTasks(rawTasks.map(toTaskRow))
      setEquipments(loadedEquipments)
      setInterventions(rawInterventions.map(toInterventionRow))
      if (!entryEquipmentApplied.current && entry.equipmentId !== null) {
        entryEquipmentApplied.current = true
        const opened = loadedEquipments.find(e => e.id === entry.equipmentId)
        if (opened != null && isDecommissioned(opened)) setOutOfServiceOpen(true)
      }
      if (!entryStepChecked.current) {
        entryStepChecked.current = true
        if (entry.taskId !== null && !rawTasks.some(t => t.id === entry.taskId)) setStep(1)
      }
      // A later success clears the error Try again was shown for.
      setLoadError(null)
      setLoaded(true)
    } catch {
      if (signal?.aborted || call !== reloads.current) return
      setLoadError(logWorkLoadError())
      setLoaded(true)
    }
  }, [slug, entry.equipmentId, entry.taskId])

  useEffect(() => {
    const controller = new AbortController()
    reload(controller.signal)
    return () => {
      controller.abort()
      reloads.current += 1
    }
  }, [reload])

  // The object URLs of the photos held, revoked when a photo leaves the
  // list and all of them when the page unmounts (lib/logWorkPhotos.ts), so
  // a picked photo never leaks. A photo still held keeps its address, which
  // the page is still showing.
  const photosHeld = useRef<PickedPhoto[]>([])
  useEffect(() => {
    for (const url of droppedPhotoUrls(photosHeld.current, photos)) URL.revokeObjectURL(url)
    photosHeld.current = photos
  }, [photos])
  useEffect(() => () => {
    for (const photo of photosHeld.current) URL.revokeObjectURL(photo.url)
  }, [])

  /**
   * A refresh after a save or an undo, quiet: it sets the rows it loads and
   * leaves the page as it is when a request fails, a session ended meanwhile
   * included, so a failed refresh never hides the result dialog or the form
   * held in state. The result's next
   * dates are read from the tasks it loads, and step 2 after an undo from the
   * rows it puts back.
   */
  const refresh = useCallback(async () => {
    const call = ++reloads.current
    try {
      const [rawTasks, rawEquipments, rawInterventions] = await Promise.all([
        stepTaskApi.listTasks({ slug, today: apiToday() }),
        stepEquipmentApi.listEquipments({ slug }),
        stepInterventionApi.listInterventions({ slug }),
      ])
      if (call !== reloads.current) return
      setTasks(rawTasks.map(toTaskRow))
      setEquipments(rawEquipments.map(toEquipmentRow))
      setInterventions(rawInterventions.map(toInterventionRow))
    } catch { /* quiet: the rows stay as they are */ }
  }, [slug])

  // Leaving with something filled in asks first (doc/gui/interventions.md,
  // "Saving"). A save, a photo retry or an undo running counts as filled in:
  // leaving would cut it off. The result dialog open means the jobs are
  // saved, so leaving then drops only the dialog, and asks only while photos
  // could not be added: they are kept here alone.
  const busy = saving || retrying || undoing
  const draft: LogWorkDraft = { ticked, oneOffText, filter, photoCount: photos.length, details }
  const openedWith: LogWorkDraft = {
    ticked: initialTicked, oneOffText: '', filter: '', photoCount: 0, details: initialDetails,
  }
  const unsaved = busy || (result === null ? logWorkUnsaved(openedWith, draft) : result.photoFailures.length > 0)
  const { pendingLeave, go, leave, keep } = useLeaveGuard(unsaved)

  // Escape answers Keep editing on the leave question.
  useEffect(() => {
    if (pendingLeave === null) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') keep()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [pendingLeave, keep])

  // A step change goes to the top of the page and focuses the step's title,
  // so the new step is seen and announced from its start. The first render
  // is no change: the page opens where the address sent it.
  const stepTitle = useRef<HTMLHeadingElement>(null)
  const previousStep = useRef(step)
  useEffect(() => {
    if (previousStep.current === step) return
    previousStep.current = step
    window.scrollTo(0, 0)
    stepTitle.current?.focus({ preventScroll: true })
  }, [step])

  function onToggle(task: TaskRow) {
    if (task.id == null) return
    const id = task.id
    setTicked(previous => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  if (!loaded) return <PageLoading title={i18n._('Log work')} />

  if (loadError !== null) {
    return (
      <section className="page">
        <LoadFailed message={loadError} onRetry={() => reload()} />
      </section>
    )
  }

  const sections = logWorkSections(tasks, equipments, filter, entry.equipmentId)
  const count = jobCount(ticked, tasks, oneOffText)
  // The leave question a navigation link gets, and Done on a result with
  // photos missing; Back, reload and a closed tab get the browser's own asking.
  const leaveQuestion = pendingLeave !== null && <LeaveWithoutSaving onLeave={leave} onKeep={keep} />
  const equipmentNameOf = (task: TaskRow) => equipments.find(e => e.id === task.equipmentId)?.name ?? ''
  // The equipment a one-off repair was on: those in service first, then the
  // decommissioned ones, marked (lib/interventionForm.ts).
  const choices = equipmentChoices([...equipments].sort(byName))
  // The one picked, else the equipment the page opened from when the space
  // has it, else the first in service.
  const openedEquipmentId = entry.equipmentId !== null && choices.some(c => c.id === entry.equipmentId) ? entry.equipmentId : null
  const oneOffEquipment = oneOffEquipmentId ?? openedEquipmentId ?? choices[0]?.id ?? null

  function onPickPhotos(files: File[]) {
    setPhotos(previous => [...previous, ...files.map(file => ({ file, url: URL.createObjectURL(file), key: randomUploadKey() }))])
  }

  // The save (doc/gui/interventions.md, "Saving"): the readings read again,
  // and nothing saved when an untouched one changed; then the jobs in one batch, all
  // or nothing; a refusal keeps everything as typed and names the job concerned;
  // then the photos, each sent once and copied to the other jobs.
  async function onSave() {
    if (saving || result !== null) return
    const jobs = step2Jobs(ticked, tasks, oneOffText, oneOffEquipment)
    if (jobs.length === 0 || !canSaveDetails(details, expiryTasksOf(jobs))) return
    setSaving(true)
    setRefusal(null)
    setReadingNotes({})
    const check = await checkReadings(readingFieldsOf(jobs, details, equipments), stepEquipmentApi)
    if (check.kind === 'failed') {
      setRefusal({ index: null, reason: check.reason })
      setSaving(false)
      return
    }
    if (check.changed.length > 0) {
      setEquipments(current => withReadings(current, check.readings))
      setReadingNotes(changedNotes(check.changed, check.readings, 'page'))
      setSaving(false)
      return
    }
    const saved = await saveBatch(slug, batchInputOf(jobs, details, equipments), interventionApi)
    if (saved.kind === 'refused') {
      setRefusal({ index: saved.index, reason: saved.reason })
      setSaving(false)
      return
    }
    const ids = saved.result.interventions.flatMap(i => (i.id == null ? [] : [i.id]))
    const photoFailures = await sendPhotos(photos.map(photo => ({ file: photo.file, key: photo.key })), ids, stepInterventionApi)
    // The result's next dates are read from the tasks as the save left them.
    await refresh()
    setResult({ count: jobs.length, interventions: saved.result.interventions, undo: saved.result.undo, photoFailures })
    setSaving(false)
  }

  // Try again sends only what a failed photo still owes the jobs. Undo and
  // Done wait while it runs: an undo during it would delete the jobs the
  // retry still owes photos to.
  async function onRetryPhotos() {
    if (result === null || retrying || undoing) return
    setRetrying(true)
    const ids = result.interventions.flatMap(i => (i.id == null ? [] : [i.id]))
    const photoFailures = await sendPhotos(result.photoFailures, ids, stepInterventionApi)
    setResult({ ...result, photoFailures })
    setRetrying(false)
  }

  // Undo (doc/gui/interventions.md, "Undo"): the token sent back as it is
  // takes the jobs and their photos back and puts back what they changed;
  // the page then returns to step 2 with everything as typed. Refused when
  // something changed since, it changes nothing and says so in the dialog.
  async function onUndo() {
    if (result === null || undoing || retrying) return
    setUndoing(true)
    setUndoRefusal(null)
    const failure = await undoBatch(slug, result.undo, interventionApi)
    if (failure === null) {
      await refresh()
      setResult(null)
    } else {
      setUndoRefusal(failure)
    }
    setUndoing(false)
  }

  if (step === 2) {
    return (
      <>
        <LogWorkStep2
          jobs={step2Jobs(ticked, tasks, oneOffText, oneOffEquipment)}
          equipments={equipments}
          interventions={interventions}
          values={details}
          onChange={setDetails}
          titleRef={stepTitle}
          onBack={() => {
            setRefusal(null)
            setReadingNotes({})
            setStep(1)
          }}
          photos={photos}
          onPickPhotos={onPickPhotos}
          onSave={onSave}
          saving={saving}
          refusal={refusal}
          readingNotes={readingNotes}
        />
        {result !== null && (
          <LogWorkResult
            title={resultTitle(result.count)}
            lines={resultLines(result.interventions, tasks, equipments)}
            photoFailures={result.photoFailures.length}
            photoReasons={photoFailureReasons(result.photoFailures)}
            retrying={retrying}
            onRetry={onRetryPhotos}
            undoing={undoing}
            undoRefusal={undoRefusal}
            onUndo={onUndo}
            onDone={() => go(doneDestination(slug, entry, document.referrer, window.location.origin))}
            question={leaveQuestion}
          />
        )}
        {result === null && leaveQuestion}
      </>
    )
  }

  return (
    <section className="page log-work">
      <h1 ref={stepTitle} tabIndex={-1}><Trans id="Log work">Log work</Trans></h1>
      <p className="log-work__lead"><Trans>Tick everything you did. You give the date and place once.</Trans></p>
      <input
        type="search"
        className="log-work__filter"
        aria-label={i18n._('Filter tasks')}
        placeholder={i18n._('Filter by task or equipment')}
        value={filter}
        onChange={e => setFilter(e.target.value)}
      />
      {sections.length === 0 ? (
        <p className="page__empty"><Trans>No task matches.</Trans></p>
      ) : (
        sections.map(section => {
          const folded = section.id === 'out-of-service'
          const shown = folded && !outOfServiceOpen ? [] : section.tasks
          return (
            <section key={section.id} className="log-work__section">
              <h2>
                {folded ? (
                  <button
                    type="button"
                    className="log-work__fold"
                    aria-expanded={outOfServiceOpen}
                    onClick={() => setOutOfServiceOpen(open => !open)}
                  >
                    {section.heading}
                  </button>
                ) : section.heading}
              </h2>
              {shown.map(task => (
                <TaskChoice
                  key={task.id}
                  task={task}
                  equipmentName={equipmentNameOf(task)}
                  checked={task.id != null && ticked.has(task.id)}
                  onToggle={onToggle}
                />
              ))}
            </section>
          )
        })
      )}
      <section className="log-work__section">
        <h2><Trans>Something else?</Trans></h2>
        <div className="log-work__one-off">
          <div className="form-field">
            <label className="form-field__label" htmlFor="log-work-one-off"><Trans>One-off repair</Trans></label>
            <input
              id="log-work-one-off"
              type="text"
              placeholder={i18n._('What did you fix?')}
              value={oneOffText}
              onChange={e => setOneOffText(e.target.value)}
            />
          </div>
          <div className="form-field">
            <label className="form-field__label" htmlFor="log-work-one-off-equipment"><Trans>On</Trans></label>
            <select
              id="log-work-one-off-equipment"
              value={oneOffEquipment === null ? '' : String(oneOffEquipment)}
              onChange={e => setOneOffEquipmentId(e.target.value === '' ? null : Number(e.target.value))}
            >
              {choices.map(choice => (
                <option key={choice.id} value={choice.id}>{choice.label}</option>
              ))}
            </select>
          </div>
        </div>
      </section>
      <div className="log-work__continue-bar">
        <button
          type="button"
          className="button button--main log-work__continue"
          disabled={count === 0}
          onClick={() => setStep(2)}
        >
          {continueLabel(count)}
        </button>
      </div>
      {leaveQuestion}
    </section>
  )
}

/**
 * The result of a saved batch (doc/gui/interventions.md, "The result" and
 * "Undo"): the count of jobs logged, each saved job with its name, its
 * equipment and what comes next of it — a task's next date or how late it
 * still is, a one-off repair in the history —, a photo that could not be
 * added with Try again and the server's reason, Undo until the dialog is closed, and Done, which
 * returns to the page Log work was opened from, or to Home. While a retry or
 * an undo runs, Try again, Undo and Done wait: none may cut the other off.
 * The dialog takes the focus and keeps it inside, and Escape answers Done,
 * as the app's other dialogs do (FormDialog, ConfirmDialog). The page's
 * leave question is asked inside it, so it takes the keys.
 */
function LogWorkResult({ title, lines, photoFailures, photoReasons, retrying, onRetry, undoing, undoRefusal, onUndo, onDone, question }: {
  title: string
  lines: ResultLine[]
  photoFailures: number
  photoReasons: string[]
  retrying: boolean
  onRetry: () => void
  undoing: boolean
  undoRefusal: string | null
  onUndo: () => void
  onDone: () => void
  question: ReactNode
}) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  useDialogFocus(overlayRef)
  const asking = Boolean(question)
  // The dialog takes the focus when it opens, and takes it back when the
  // leave question closes.
  useEffect(() => {
    if (!asking && !panelRef.current?.contains(document.activeElement)) panelRef.current?.focus()
  }, [asking])
  // Escape answers Done, unless a retry or an undo runs: none may cut the
  // other off, as the buttons wait too. While the question is asked, Escape
  // is its own.
  useEscapeToClose(!(retrying || undoing || asking), onDone)

  return (
    <div ref={overlayRef} className="modal-overlay">
      <div ref={panelRef} className="modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <h2 className="modal__title">{title}</h2>
        <div className="log-work__result-lines">
          {lines.map(line => (
            <div key={line.key} className="log-work__result-line">
              <span className="list-row__text">
                <span className="list-row__title">{line.name}</span>
                <span className="list-row__subtitle">{line.equipmentName}</span>
              </span>
              {line.text !== null && <span className="log-work__result-next">{line.text}</span>}
            </div>
          ))}
        </div>
        {photoFailures > 0 && (
          <div className="flash flash--error">
            {photoFailureText(photoFailures)}{' '}
            <button type="button" className="button button--text" onClick={onRetry} disabled={retrying || undoing}>
              {retrying ? <Trans>Trying again...</Trans> : <Trans id="Try again">Try again</Trans>}
            </button>
            {photoReasons.map(reason => <div key={reason}>{reason}</div>)}
          </div>
        )}
        {undoRefusal !== null && <div className="flash flash--error">{undoRefusal}</div>}
        <div className="modal__actions">
          <button type="button" className="button button--main" onClick={onDone} disabled={retrying || undoing}><Trans id="Done">Done</Trans></button>
          <button type="button" className="button button--secondary" onClick={onUndo} disabled={undoing || retrying}>
            {undoing ? <Trans>Undoing...</Trans> : <Trans id="Undo">Undo</Trans>}
          </button>
        </div>
      </div>
      {question}
    </div>
  )
}

/** A task to tick: its checkbox, its name, its equipment, and its timing text on the right of the row (doc/gui/interventions.md, "Step 1: choose the jobs"). */
function TaskChoice({ task, equipmentName, checked, onToggle }: {
  task: TaskRow
  equipmentName: string
  checked: boolean
  onToggle: (task: TaskRow) => void
}) {
  const timing = timingText(task)
  return (
    <label className="list-row log-work__task">
      <input type="checkbox" checked={checked} onChange={() => onToggle(task)} />
      <span className="list-row__text">
        <span className="list-row__title">{task.name}</span>
        <span className="list-row__subtitle">{equipmentName}</span>
      </span>
      {timing !== null && <span className={`list-row__value text-${timing.color}`}>{timing.short}</span>}
    </label>
  )
}
