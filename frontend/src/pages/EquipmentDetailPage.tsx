import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, ReactNode } from 'react'
import { EquipmentApi, InterventionApi, TaskApi } from '@generated/api'
import { apiConfig, uploadConfig } from '@/api/config'
import { downloadMarkdownFile } from '@/download'
import { CounterQuestionModal } from '@/components/CounterQuestionModal'
import { DeleteInterventionModal } from '@/components/DeleteInterventionModal'
import { FullInterventionModal } from '@/components/FullInterventionModal'
import { HistoryList } from '@/components/HistoryList'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { IconPicker } from '@/components/IconPicker'
import { MoreMenu } from '@/components/MoreMenu'
import { Photos } from '@/components/Photos'
import { PhotoViewer } from '@/components/PhotoViewer'
import { ReadingDoubtModal } from '@/components/ReadingDoubtModal'
import { apiToday, formatCalendarDate, today } from '@/lib/calendar-date'
import { isDecommissioned } from '@/lib/decommissioning'
import { descriptionText, detailHoursClassName, detailTabs, equipmentLoadError, hourMeterText } from '@/lib/equipmentDetail'
import type { DetailTab } from '@/lib/equipmentDetail'
import { addingDocumentText, deleteDocument, deleteDocumentQuestion, documentMetaClassName, documentMetaText, documentOpenKind, documentViewUrl, uploadDocument } from '@/lib/equipmentDocuments'
import type { MenuItem } from '@/lib/menuItems'
import { iconChanged, saveIcon, shownIcon } from '@/lib/equipmentForm'
import { formatHours } from '@/lib/format'
import { COMMISSIONED_AT_HASH, fillIns, hasNoReading, isIncomplete, lacksCommissioningDate, lacksReading, NO_READING_TEXT } from '@/lib/incomplete'
import { statusBadge } from '@/lib/equipmentGroups'
import type { InterventionFormSource } from '@/lib/interventionForm'
import { equipmentInterventions, interventionTaskLabel, lastInterventionOfTask, newestFirst } from '@/lib/interventions'
import { isReplacement, replacedEquipmentIds } from '@/lib/meterReplacement'
import { isCounterQuestion, stillAsked } from '@/lib/readingDoubt'
import type { ReadingQuestion } from '@/lib/readingDoubt'
import { toEquipmentRow, toFileRow, toInterventionRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, FileRow, InterventionRow, TaskRow } from '@/lib/rows'
import {
  asksCurrentExpiryDate, canSaveTask, deleteTask, intervalError, newTaskForm, saveTask, taskFormOf, taskKindText,
} from '@/lib/taskForm'
import type { TaskFormValues } from '@/lib/taskForm'
import { dueIndicator, lastDoneText, photoCountText, triggerText } from '@/lib/taskRow'
import { buildTasksMarkdown, copyExport, exportedTasks, exportFilename, exportSelectionText, exportShortcuts, selectionFor, shortcutDisabled } from '@/lib/taskExport'
import { formatTimestampDate, relativeTime } from '@/lib/timestamp'
import { byUrgency } from '@/lib/urgency'
import { spacePath } from '@/lib/spaceAddress'

const equipmentApi = new EquipmentApi(apiConfig)
const taskApi = new TaskApi(apiConfig)
const interventionApi = new InterventionApi(apiConfig)

/**
 * Equipment detail: the header (icon, name, hour-meter, actions), then one of
 * four tabs, each a URL of its own: Tasks, History, Documents and Info
 * (doc/gui/equipments.md, "Equipment detail"; doc/gui/tasks.md). The Tasks
 * tab adds, edits, deletes and marks done the equipment's tasks; History logs,
 * edits and deletes its interventions; Documents uploads and deletes its files.
 * `tab` is the tab the URL names: '' for Tasks, the default.
 */
export function EquipmentDetailPage({ slug, equipmentId, tab }: { slug: string; equipmentId: number; tab: DetailTab }) {
  const [equipment, setEquipment] = useState<EquipmentRow | null>(null)
  // The equipment's tasks, and every task: the intervention form and the
  // History tab name an intervention's task from them.
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [allTasks, setAllTasks] = useState<TaskRow[]>([])
  // The equipment's interventions (equipmentInterventions).
  const [interventions, setInterventions] = useState<InterventionRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [iconError, setIconError] = useState<string | null>(null)

  const [addingTask, setAddingTask] = useState(false)
  const [editTarget, setEditTarget] = useState<{ task: TaskRow; hasIntervention: boolean; atExpiryDate: boolean } | null>(null)
  const [deleteTaskTarget, setDeleteTaskTarget] = useState<TaskRow | null>(null)
  const [exporting, setExporting] = useState(false)
  // What the last export said: "Copied 2 tasks to the clipboard".
  const [exportNotice, setExportNotice] = useState<string | null>(null)

  // What the intervention form is open for; null while it is closed.
  const [formSource, setFormSource] = useState<InterventionFormSource | null>(null)
  const [deleteInterventionTarget, setDeleteInterventionTarget] = useState<InterventionRow | null>(null)
  // The question about the reading a delete, an edit or an hour-meter
  // replacement leaves.
  const [question, setQuestion] = useState<ReadingQuestion | null>(null)

  const [documents, setDocuments] = useState<FileRow[]>([])
  const [documentsLoaded, setDocumentsLoaded] = useState(false)
  const [documentsError, setDocumentsError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  // How much of the document being uploaded is sent.
  const [uploadProgress, setUploadProgress] = useState<{ sent: number; total: number } | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [deleteDocTarget, setDeleteDocTarget] = useState<FileRow | null>(null)

  // Two reloads can overlap (a save, then a delete before the save's reload
  // has landed), and the older one's response can land last. Each reload
  // counts itself, and only the latest one sets state, so an older response
  // cannot bring back what a newer one removed (#196). Leaving the page counts
  // too, so a reload still in flight when the page goes sets nothing.
  const reloads = useRef(0)
  const documentReloads = useRef(0)

  // Resolves to the equipment loaded, or null when the load failed or was
  // aborted. A reload a newer one has overtaken sets nothing, and resolves to
  // what it loaded all the same. A later success leaves a load error in
  // place: kept on purpose (React skill, "A reload shared by the effect and
  // the handlers"); changing it is its own issue.
  const reload = useCallback(async (signal?: AbortSignal): Promise<EquipmentRow | null> => {
    const call = ++reloads.current
    let fresh: EquipmentRow | null = null
    try {
      const [eq, ts, invs, allTs] = await Promise.all([
        equipmentApi.getEquipment({ id: equipmentId }, { signal }),
        taskApi.listTasksByEquipment({ equipmentId, today: apiToday() }, { signal }),
        interventionApi.listInterventions({ slug }, { signal }),
        taskApi.listTasks({ slug, today: apiToday() }, { signal }),
      ])
      if (signal?.aborted) return null
      fresh = toEquipmentRow(eq)
      if (call !== reloads.current) return fresh
      const equipmentTasks = ts.map(toTaskRow)
      setTasks(equipmentTasks)
      // What the last export said no longer matches the tasks.
      setExportNotice(null)
      setAllTasks(allTs.map(toTaskRow))
      setInterventions(equipmentInterventions(invs.map(toInterventionRow), equipmentId, equipmentTasks))
      setEquipment(fresh)
    } catch (err: unknown) {
      if (signal?.aborted || call !== reloads.current) return null
      setLoadError(equipmentLoadError(err))
    }
    setLoaded(true)
    return fresh
  }, [slug, equipmentId])

  // The documents load on every tab.
  const reloadDocuments = useCallback(async (signal?: AbortSignal) => {
    const call = ++documentReloads.current
    try {
      const files = await equipmentApi.listEquipmentFiles({ equipmentId }, { signal })
      if (signal?.aborted || call !== documentReloads.current) return
      setDocuments(files.map(toFileRow))
      setDocumentsError(null)
    } catch {
      if (signal?.aborted || call !== documentReloads.current) return
      setDocumentsError('Failed to load documents')
    }
    setDocumentsLoaded(true)
  }, [equipmentId])

  useEffect(() => {
    const controller = new AbortController()
    reload(controller.signal)
    return () => {
      controller.abort()
      reloads.current += 1
    }
  }, [reload])

  useEffect(() => {
    const controller = new AbortController()
    reloadDocuments(controller.signal)
    return () => {
      controller.abort()
      documentReloads.current += 1
    }
  }, [reloadDocuments])

  // ── Tasks ──

  // atExpiryDate: opened by "Set expiry date", at that field.
  function openEditTask(task: TaskRow, atExpiryDate = false) {
    if (task.id == null) return
    // Asked once, when the form opens.
    setEditTarget({ task, hasIntervention: lastInterventionOfTask(interventions, task.id) != null, atExpiryDate })
  }

  async function onTaskSaved() {
    setAddingTask(false)
    setEditTarget(null)
    await reload()
  }

  // The photos of a task are saved at once, whatever the form's Save or
  // Cancel: once the form closes, the rows show their count.
  async function onEditClosed() {
    setEditTarget(null)
    await reload()
  }

  async function onTaskDeleted() {
    setDeleteTaskTarget(null)
    await reload()
  }

  function openExport() {
    setExportNotice(null)
    setExporting(true)
  }

  function onExported(message: string) {
    setExporting(false)
    setExportNotice(message)
  }

  function openDone(task: TaskRow) {
    if (task.id == null) return
    setFormSource({ done: { taskId: task.id } })
  }

  // ── Interventions ──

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

  async function onInterventionDeleted(before: ReadingQuestion | null) {
    setDeleteInterventionTarget(null)
    await reloadAndAsk(before)
  }

  async function onReadingSet() {
    setQuestion(null)
    await reload()
  }

  // ── Icon ──

  async function changeIcon(icon: string) {
    const eq = equipment
    if (!eq || !iconChanged(eq, icon)) return
    setIconError(null)
    // Optimistic: the new icon shows at once, and the old one comes back if
    // the save fails.
    setEquipment({ ...eq, icon })
    const failure = await saveIcon(eq, icon, equipmentApi)
    if (failure !== null) {
      setEquipment(eq)
      setIconError(failure)
    }
  }

  // ── Documents ──

  async function onUploadChange(e: ChangeEvent<HTMLInputElement>) {
    // Read before the first await: React clears currentTarget once the
    // handler returns.
    const input = e.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setUploading(true)
    setUploadError(null)
    setUploadProgress(null)
    // A client of its own: it reports this upload's progress.
    const uploader = new EquipmentApi(uploadConfig((sent, total) => setUploadProgress({ sent, total })))
    const failure = await uploadDocument(equipmentId, file, uploader)
    if (failure === null) await reloadDocuments()
    else setUploadError(failure)
    setUploading(false)
    input.value = ''
  }

  async function onDocumentDeleted() {
    setDeleteDocTarget(null)
    await reloadDocuments()
  }

  let content: ReactNode
  if (!loaded) content = <p className="page__empty">Loading...</p>
  else if (loadError) content = <div className="flash flash--error">{loadError}</div>
  else if (!equipment) content = <p className="page__empty">Equipment not found.</p>
  else {
    const eq = equipment
    const sortedTasks = [...tasks].sort(byUrgency)
    const incompleteBadge = isIncomplete(eq, tasks) ? statusBadge('incomplete') : null
    const noReading = hasNoReading(eq)
    const hoursHref = spacePath(slug, '/equipments/' + equipmentId + '/edit/hours')
    const commissioningHref = spacePath(slug, '/equipments/' + equipmentId + '/edit') + COMMISSIONED_AT_HASH
    content = (
      <>
        <div className="detail-header">
          <div className="detail-header__top">
            <div className="detail-header__title">
              <IconPicker current={eq.icon ?? ''} onSelect={changeIcon} variant="avatar" />
              <h1>{eq.name}</h1>
              {isDecommissioned(eq) && <span className="due-indicator due-indicator--decommissioned">Out of service</span>}
              {incompleteBadge && <span className={incompleteBadge.className}>{incompleteBadge.label}</span>}
            </div>
            <div className="detail-header__actions">
              {eq.tracksHours && <a href={hoursHref} className={noReading ? 'btn btn--accent' : 'btn'}>{noReading ? 'Enter reading' : 'Update hours'}</a>}
              {eq.tracksHours && !noReading && <a href={spacePath(slug, '/equipments/' + equipmentId + '/edit/hours/correct')} className="btn">Correct reading</a>}
              {eq.tracksHours && <button className="btn" onClick={() => setFormSource({ replacement: { equipmentId } })}>Hour meter replaced</button>}
              <a href={spacePath(slug, '/equipments/' + equipmentId + '/edit')} className="btn">Edit</a>
              <a href={spacePath(slug, '/equipments/' + equipmentId + '/delete')} className="btn">Delete</a>
            </div>
          </div>
          {eq.tracksHours && (
            <div className="detail-header__hours">
              {noReading
                ? <span className={lacksReading(eq) ? 'no-reading' : undefined}>{NO_READING_TEXT}</span>
                : (
                  <>
                    <span>{formatHours(eq.hours)}</span>
                    {interventions.some(isReplacement) && <span>• total {formatHours(eq.hoursTotal)}</span>}
                    <span className={detailHoursClassName(eq)}>• updated {relativeTime(eq.hoursUpdatedAt)}</span>
                  </>
                )}
            </div>
          )}
          {eq.commissionedAt ? <div className="detail-header__meta">In service since {formatCalendarDate(eq.commissionedAt)}</div> : null}
          {iconError && <div className="flash flash--error">{iconError}</div>}
        </div>

        <nav className="sub-tabs">
          {detailTabs(slug, equipmentId, tab).map(t => <a key={t.tab} href={t.href} className={t.className}>{t.label}</a>)}
        </nav>

        <div className="tab-content">
          {tab === '' && exportNotice && <div className="flash flash--success" role="status">{exportNotice}</div>}
          {tab === '' && (
            <TasksTab
              reportHref={spacePath(slug, '/equipments/' + equipmentId + '/report')}
              hoursHref={hoursHref}
              commissioningHref={commissioningHref}
              tasks={sortedTasks}
              interventions={interventions}
              onAdd={() => setAddingTask(true)}
              onExport={openExport}
              onDone={openDone}
              onEdit={task => openEditTask(task)}
              onSetExpiryDate={task => openEditTask(task, true)}
              onDelete={setDeleteTaskTarget}
            />
          )}
          {tab === 'history' && (
            <HistoryTab
              interventions={interventions}
              allTasks={allTasks}
              onLog={() => setFormSource({ new: { equipmentId } })}
              onEdit={inv => setFormSource({ edit: inv })}
              onDelete={setDeleteInterventionTarget}
            />
          )}
          {tab === 'documents' && (
            <DocumentsTab
              documents={documents}
              loaded={documentsLoaded}
              error={documentsError}
              uploading={uploading}
              uploadProgress={uploadProgress}
              uploadError={uploadError}
              onUpload={onUploadChange}
              onDelete={setDeleteDocTarget}
            />
          )}
          {tab === 'info' && <InfoTab equipment={eq} setDateHref={lacksCommissioningDate(tasks) ? commissioningHref : null} />}
        </div>

        {addingTask && (
          <TaskFormModal
            slug={slug}
            equipmentId={equipmentId}
            hasIntervention={false}
            tracksHours={eq.tracksHours ?? false}
            onClose={() => setAddingTask(false)}
            onSaved={onTaskSaved}
          />
        )}
        {editTarget && (
          <TaskFormModal
            slug={slug}
            equipmentId={equipmentId}
            task={editTarget.task}
            hasIntervention={editTarget.hasIntervention}
            atExpiryDate={editTarget.atExpiryDate}
            tracksHours={eq.tracksHours ?? false}
            onClose={onEditClosed}
            onSaved={onTaskSaved}
          />
        )}
        {exporting && (
          <ExportTasksModal
            equipment={eq}
            tasks={sortedTasks}
            interventions={interventions}
            onCancel={() => setExporting(false)}
            onExported={onExported}
          />
        )}
        {deleteTaskTarget && (
          <DeleteTaskModal task={deleteTaskTarget} onCancel={() => setDeleteTaskTarget(null)} onDeleted={onTaskDeleted} />
        )}
        {deleteDocTarget && (
          <DeleteDocumentModal
            equipmentId={equipmentId}
            file={deleteDocTarget}
            onCancel={() => setDeleteDocTarget(null)}
            onDeleted={onDocumentDeleted}
          />
        )}
        {formSource && (
          <FullInterventionModal
            slug={slug}
            source={formSource}
            equipments={[eq]}
            tasks={allTasks}
            interventions={interventions}
            equipmentIdFixed={equipmentId}
            onClose={() => setFormSource(null)}
            onSaved={onFormSaved}
          />
        )}
        {question && (isCounterQuestion(question)
          ? <CounterQuestionModal question={question} onKeep={() => setQuestion(null)} onSet={onReadingSet} />
          : <ReadingDoubtModal slug={slug} doubt={question} onKeep={() => setQuestion(null)} />)}
        {deleteInterventionTarget && (
          <DeleteInterventionModal
            intervention={deleteInterventionTarget}
            context={{ equipments: [eq], tasks: allTasks, interventions }}
            onCancel={() => setDeleteInterventionTarget(null)}
            onDeleted={onInterventionDeleted}
          />
        )}
      </>
    )
  }

  return (
    <section className="page">
      <a href={spacePath(slug, '/equipments')} className="back-link">&larr; Back to Equipment</a>
      {content}
    </section>
  )
}

// ── Tabs ──

interface TasksTabProps {
  /** The address of the equipment's Report page. */
  reportHref: string
  /** The Update hours form's address, for "Enter reading". */
  hoursHref: string
  /** The edit form's address at the date of commissioning, for "Set commissioning date". */
  commissioningHref: string
  /** The equipment's tasks, already in urgency order (byUrgency). */
  tasks: TaskRow[]
  /** The equipment's interventions, for each task's "Last:". */
  interventions: InterventionRow[]
  onAdd: () => void
  onExport: () => void
  onDone: (task: TaskRow) => void
  onEdit: (task: TaskRow) => void
  /** Opens Edit task at Current expiry date. */
  onSetExpiryDate: (task: TaskRow) => void
  onDelete: (task: TaskRow) => void
}

/** The Tasks tab: "Export", "Report" and "+ Add task", then each task with its urgency, what fills it in when it is incomplete, trigger and last intervention (doc/gui/tasks.md). */
function TasksTab({ reportHref, hoursHref, commissioningHref, tasks, interventions, onAdd, onExport, onDone, onEdit, onSetExpiryDate, onDelete }: TasksTabProps) {
  return (
    <>
      <div className="tab-toolbar">
        <h2>Maintenance program</h2>
        <div className="tab-toolbar__actions">
          {tasks.length > 0 && <button className="btn" onClick={onExport}>Export</button>}
          {tasks.length > 0 && <a className="btn" href={reportHref}>Report</a>}
          <button className="btn btn--accent" onClick={onAdd}>+ Add task</button>
        </div>
      </div>
      {tasks.length === 0
        // The link keeps href="#": the click opens Add task
        // and adds "#" to the URL.
        ? <p className="page__empty">No maintenance program yet for this equipment. <a href="#" onClick={onAdd}>Add the first task</a>.</p>
        : (
          <div className="task-list-compact">
            {tasks.map(t => {
              const indicator = dueIndicator(t)
              const photos = photoCountText(t.photoCount)
              const missing = fillIns(t)
              return (
                <div key={t.id} className="task-row">
                  <div className="task-row__info">
                    <p className="task-row__name">{t.name}</p>
                    {indicator && <p className="task-row__meta"><span className={indicator.className}>{indicator.text}</span></p>}
                    {missing.length > 0 && (
                      <div className="task-row__fill-ins">
                        {missing.map(m => (
                          m.missing === 'expiry_date'
                            ? <button key={m.missing} className="btn btn--small" onClick={() => onSetExpiryDate(t)}>{m.label}</button>
                            : <a key={m.missing} className="btn btn--small" href={m.missing === 'hours_reading' ? hoursHref : commissioningHref}>{m.label}</a>
                        ))}
                      </div>
                    )}
                    <p className="task-row__interval">{triggerText(t)}</p>
                    <p className="task-row__meta">Last: {lastDoneText(lastInterventionOfTask(interventions, t.id))}{photos && <> · {photos}</>}</p>
                  </div>
                  <div className="task-row__actions">
                    <button className="btn btn--small" onClick={() => onDone(t)}>Log work</button>
                    <button className="btn btn--small" onClick={() => onEdit(t)}>Edit</button>
                    {/* Not red: the Del opens the confirm, whose own Delete is the only red button (design.md, principle 4). */}
                    <button className="btn btn--small" onClick={() => onDelete(t)}>Del</button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
    </>
  )
}

interface HistoryTabProps {
  /** The equipment's interventions; the tab lists them newest first. */
  interventions: InterventionRow[]
  /** Every task, to name each intervention's. */
  allTasks: TaskRow[]
  onLog: () => void
  onEdit: (intervention: InterventionRow) => void
  onDelete: (intervention: InterventionRow) => void
}

/** The History tab: "+ Log work", then the equipment's interventions with Edit and Del. */
function HistoryTab({ interventions, allTasks, onLog, onEdit, onDelete }: HistoryTabProps) {
  const sorted = newestFirst(interventions)
  return (
    <>
      <div className="tab-toolbar">
        <h2>History</h2>
        <button className="btn btn--accent" onClick={onLog}>+ Log work</button>
      </div>
      {sorted.length === 0
        ? <p className="page__empty">No history yet for this equipment.</p>
        : (
          <HistoryList
            replacedEquipments={replacedEquipmentIds(interventions)}
            interventions={sorted}
            taskHeading="Task"
            labelOf={inv => interventionTaskLabel(inv, allTasks)}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        )}
    </>
  )
}

interface DocumentsTabProps {
  documents: FileRow[]
  loaded: boolean
  error: string | null
  uploading: boolean
  uploadProgress: { sent: number; total: number } | null
  uploadError: string | null
  onUpload: (e: ChangeEvent<HTMLInputElement>) => void
  onDelete: (file: FileRow) => void
}

/**
 * The Documents tab (doc/gui/photos.md, "Documents"): "Add a document", then
 * each file with its name, its type, size and date. Tapping a row opens a PDF
 * in the browser, an image in the viewer, and downloads any other file; a
 * file gone from the server does not open. The row's ⋯ holds Download and
 * Delete.
 */
function DocumentsTab({ documents, loaded, error, uploading, uploadProgress, uploadError, onUpload, onDelete }: DocumentsTabProps) {
  // The document image open in the viewer.
  const [viewing, setViewing] = useState<FileRow | null>(null)

  let list: ReactNode
  if (!loaded) list = <p className="page__empty">Loading...</p>
  else if (error) list = <div className="flash flash--error">{error}</div>
  else if (documents.length === 0) {
    list = (
      <p className="page__empty">No documents attached.{' '}
        <label className="upload-inline">Add your first document<input type="file" className="visually-hidden" onChange={onUpload} /></label>
      </p>
    )
  } else {
    list = (
      <div className="doc-list">
        {documents.map(f => <DocumentRow key={f.name} file={f} onOpen={() => setViewing(f)} onDelete={() => onDelete(f)} />)}
      </div>
    )
  }

  return (
    <>
      <div className="tab-toolbar">
        <h2>Documents</h2>
        <label className="btn btn--accent">
          {uploading ? addingDocumentText(uploadProgress) : 'Add a document'}
          <input type="file" className="visually-hidden" onChange={onUpload} disabled={uploading} />
        </label>
      </div>
      {uploadError && <div className="flash flash--error">{uploadError}</div>}
      {list}
      {viewing != null && (
        <PhotoViewer
          images={[{ name: viewing.name, url: documentViewUrl(viewing.url), originalName: viewing.originalName }]}
          index={0}
          onIndexChange={() => {}}
          onClose={() => setViewing(null)}
          menuItems={[{ label: 'Download', href: viewing.url, download: viewing.originalName }]}
        />
      )}
    </>
  )
}

/** One document's row: what tapping it does, and its ⋯ menu. */
function DocumentRow({ file, onOpen, onDelete }: { file: FileRow, onOpen: () => void, onDelete: () => void }) {
  const kind = documentOpenKind(file)
  const info = (
    <span className="doc-row__info">
      <span className="doc-row__name">{file.originalName}</span>
      <span className={documentMetaClassName(file)}>{documentMetaText(file)}</span>
    </span>
  )
  const menuItems: MenuItem[] = [
    ...(!file.missing ? [{ label: 'Download', href: file.url, download: file.originalName }] : []),
    { label: 'Delete', danger: true, onSelect: onDelete },
  ]
  return (
    <div className="doc-row">
      {kind === 'pdf' && <a className="doc-row__open" href={documentViewUrl(file.url)} target="_blank" rel="noopener noreferrer">{info}</a>}
      {kind === 'image' && <button type="button" className="doc-row__open" onClick={onOpen}>{info}</button>}
      {kind === 'download' && <a className="doc-row__open" href={file.url} download={file.originalName}>{info}</a>}
      {kind === 'none' && <div className="doc-row__open">{info}</div>}
      <MoreMenu label={`More actions for ${file.originalName}`} items={menuItems} />
    </div>
  )
}

interface InfoTabProps {
  equipment: EquipmentRow
  /** Where the date of commissioning is set, while a months task lacks it as its starting point; null otherwise. */
  setDateHref: string | null
}

/** The Info tab: the equipment's metadata, read-only; the edit form changes it. */
function InfoTab({ equipment: eq, setDateHref }: InfoTabProps) {
  const incomplete = statusBadge('incomplete')
  return (
    <div className="info-tab">
      <div className="form-field">
        <label className="form-field__label">Name</label>
        <p>{eq.name}</p>
      </div>
      <div className="form-field">
        <label className="form-field__label">Notes</label>
        <p>{descriptionText(eq)}</p>
      </div>
      <div className="form-field">
        <label className="form-field__label">Icon</label>
        <p>{shownIcon(eq.icon)} <span className="form-field__hint">— shown in lists and on Home</span></p>
      </div>
      {eq.commissionedAt ? (
        <div className="form-field">
          <label className="form-field__label">In service since</label>
          <p>{formatCalendarDate(eq.commissionedAt)}</p>
        </div>
      ) : setDateHref && (
        <div className="form-field">
          <label className="form-field__label">In service since</label>
          <p>Not set <span className={incomplete.className}>{incomplete.label}</span>{' '}<a className="btn btn--small" href={setDateHref}>Set date</a></p>
        </div>
      )}
      {isDecommissioned(eq) && (
        <div className="form-field">
          <label className="form-field__label">Out of service since</label>
          <p>{formatCalendarDate(eq.decommissionedAt)}</p>
        </div>
      )}
      <div className="toggle-row">
        <span className="toggle-row__label">Hour meter tracking</span>
        <span>{hourMeterText(eq)}</span>
      </div>
      {eq.tracksHours && (
        <div className="form-field">
          <label className="form-field__label">Current hours</label>
          <p>{hasNoReading(eq) ? NO_READING_TEXT : formatHours(eq.hours)}</p>
        </div>
      )}
      <div className="form-field">
        <label className="form-field__label">Created</label>
        <p>{formatTimestampDate(eq.createdAt)}</p>
      </div>
    </div>
  )
}

// ── Modals ──

interface TaskFormModalProps {
  slug: string
  equipmentId: number
  /** The task to edit; none for Add task. */
  task?: TaskRow
  /** Whether the task has an intervention: an expiry task's form then no longer asks for its current expiry date. */
  hasIntervention: boolean
  /** Opens with the focus on Current expiry date ("Set expiry date"). */
  atExpiryDate?: boolean
  /** The hours interval shows only on an equipment that tracks hours. */
  tracksHours: boolean
  onClose: () => void | Promise<void>
  /** Called once saved; the page closes the form and reloads. */
  onSaved: () => void | Promise<void>
}

/**
 * Add task and Edit task (doc/gui/tasks.md, "Task form"). Add task offers the
 * kind; Edit task shows it as text, since it cannot change. The form starts
 * from the task, or empty, each time it opens: its state is
 * its own, dropped when it closes. It saves through saveTask, and stays open
 * with the reason when the save fails.
 */
function TaskFormModal({ slug, equipmentId, task, hasIntervention, atExpiryDate = false, tracksHours, onClose, onSaved }: TaskFormModalProps) {
  const isNew = task == null
  const [form, setForm] = useState<TaskFormValues>(() => (task ? taskFormOf(task) : newTaskForm()))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const set = (fields: Partial<TaskFormValues>) => setForm({ ...form, ...fields })
  const hoursError = intervalError(form.hoursInterval)
  const monthsError = intervalError(form.monthsInterval)

  async function onSave() {
    if (saving || !canSaveTask(form, tracksHours)) return
    setSaving(true)
    setError(null)
    const failure = await saveTask(form, { equipmentId, taskId: task?.id ?? null, tracksHours }, slug, taskApi)
    if (failure !== null) {
      setError(failure)
      setSaving(false)
      return
    }
    await onSaved()
  }

  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal">
        <h2 className="modal__title">{isNew ? 'Add task' : 'Edit task'}</h2>
        {error && <div className="flash flash--error">{error}</div>}
        <div className="form-field">
          <label className="form-field__label">Name *</label>
          <input placeholder="e.g. Oil change" value={form.name} onChange={e => set({ name: e.target.value })} />
        </div>
        <div className="form-field">
          <label className="form-field__label">What to do</label>
          <textarea placeholder="Optional" value={form.description} onChange={e => set({ description: e.target.value })}></textarea>
        </div>
        {isNew
          ? (
            <fieldset className="form-field form-field--inline task-kind">
              <legend className="form-field__label">Kind</legend>
              <label className="form-field__checkbox-label">
                <input type="radio" name="task-kind" value="interval" checked={form.kind === 'interval'} onChange={() => set({ kind: 'interval' })} /> Interval
              </label>
              <label className="form-field__checkbox-label">
                <input type="radio" name="task-kind" value="expiry" checked={form.kind === 'expiry'} onChange={() => set({ kind: 'expiry' })} /> Expiry date
              </label>
            </fieldset>
          )
          : <p className="form-field__hint">{taskKindText(form.kind)}</p>}
        {asksCurrentExpiryDate(form, hasIntervention) && (
          <div className="form-field">
            <label className="form-field__label">Current expiry date</label>
            <input type="date" aria-label="Current expiry date" autoFocus={atExpiryDate} value={form.currentExpiryDate} onChange={e => set({ currentExpiryDate: e.target.value })} />
            <p className="form-field__hint">Leave empty if you don't know it yet. The task will show as may be overdue until you enter it.</p>
          </div>
        )}
        {form.kind !== 'expiry' && (
          <div>
            {tracksHours && (
              <div className="form-field">
                <label className="form-field__label" htmlFor="task-hours-interval">Hours interval</label>
                <input
                  id="task-hours-interval"
                  type="number"
                  min="1"
                  placeholder="e.g. 100"
                  value={form.hoursInterval}
                  onChange={e => set({ hoursInterval: e.target.value })}
                  aria-invalid={hoursError ? 'true' : undefined}
                  aria-describedby={hoursError ? 'task-hours-interval-error' : undefined}
                />
                {hoursError && <p className="form-field__error" id="task-hours-interval-error">{hoursError}</p>}
              </div>
            )}
            <div className="form-field">
              <label className="form-field__label" htmlFor="task-months-interval">Months interval</label>
              <input
                id="task-months-interval"
                type="number"
                min="1"
                placeholder="e.g. 6"
                value={form.monthsInterval}
                onChange={e => set({ monthsInterval: e.target.value })}
                aria-invalid={monthsError ? 'true' : undefined}
                aria-describedby={monthsError ? 'task-months-interval-error' : undefined}
              />
              {monthsError && <p className="form-field__error" id="task-months-interval-error">{monthsError}</p>}
            </div>
          </div>
        )}
        {/* Photos attach to a saved task only: they need its id. */}
        {task?.id != null
          ? <Photos owner="task" ownerId={task.id} ownerName={task.name ?? ''} equipmentId={equipmentId} />
          : <p className="photo-hint">Save the task to attach photos.</p>}
        <div className="modal__actions">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn--accent" onClick={onSave} disabled={saving || !canSaveTask(form, tracksHours)}>
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

interface ExportTasksModalProps {
  equipment: EquipmentRow
  /** The equipment's tasks, in urgency order: the Tasks tab's. */
  tasks: TaskRow[]
  interventions: InterventionRow[]
  onCancel: () => void
  /** Called once the Markdown is copied or downloaded, with what to tell the user. */
  onExported: (message: string) => void
}

/** The dialog that copies chosen tasks, with their last intervention, as a Markdown table (doc/gui/tasks.md, "Export tasks"). */
function ExportTasksModal({ equipment, tasks, interventions, onCancel, onExported }: ExportTasksModalProps) {
  const decommissioned = isDecommissioned(equipment)
  // Opens with every task selected.
  const [selected, setSelected] = useState<number[]>(() => selectionFor('all', tasks))
  const [copying, setCopying] = useState(false)
  // What the dialog counts and copies: the selected tasks still on the tab.
  const chosen = exportedTasks(tasks, selected)
  const listed = tasks.filter((t): t is TaskRow & { id: number } => t.id != null)

  function toggle(id: number) {
    setSelected(ids => (ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id]))
  }

  async function onCopy() {
    if (copying || chosen.length === 0) return
    setCopying(true)
    try {
      const markdown = buildTasksMarkdown({ equipment, tasks: chosen, interventions, exportedOn: today() })
      const message = await copyExport(
        { markdown, count: chosen.length, filename: exportFilename(equipment.name) },
        {
          writeText: navigator.clipboard ? text => navigator.clipboard.writeText(text) : undefined,
          download: downloadMarkdownFile,
        },
      )
      onExported(message)
    } finally {
      // A download that throws must not leave Copy disabled for good.
      setCopying(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onCancel() }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Export tasks">
        <h2 className="modal__title">Export tasks</h2>
        <div className="export-shortcuts">
          {exportShortcuts.map(({ shortcut, label }) => (
            <button
              key={shortcut}
              className="btn btn--small"
              disabled={shortcutDisabled(shortcut, decommissioned)}
              onClick={() => setSelected(selectionFor(shortcut, tasks))}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="export-list">
          {listed.map(t => {
            const indicator = dueIndicator(t)
            return (
              <label key={t.id} className="export-task">
                <input
                  type="checkbox"
                  aria-label={t.name ?? ''}
                  checked={selected.includes(t.id)}
                  onChange={() => toggle(t.id)}
                />
                <span className="export-task__name">{t.name}</span>
                {indicator && <span className={indicator.className}>{indicator.text}</span>}
              </label>
            )
          })}
        </div>
        <div className="modal__actions export-footer">
          <span className="export-footer__count">{exportSelectionText(chosen.length)}</span>
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn btn--accent" onClick={onCopy} disabled={copying || chosen.length === 0}>
            Copy ({chosen.length})
          </button>
        </div>
      </div>
    </div>
  )
}

interface DeleteTaskModalProps {
  task: TaskRow
  onCancel: () => void
  /** Called once deleted; the page closes the confirmation and reloads. */
  onDeleted: () => void | Promise<void>
}

/** The confirmation before a task is deleted, with its interventions (doc/gui/tasks.md, "Flow: Delete a task"). */
function DeleteTaskModal({ task, onCancel, onDeleted }: DeleteTaskModalProps) {
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onDelete() {
    if (deleting || task.id == null) return
    setDeleting(true)
    setError(null)
    const failure = await deleteTask(task.id, taskApi)
    if (failure !== null) {
      setError(failure)
      setDeleting(false)
      return
    }
    await onDeleted()
  }

  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onCancel() }}>
      <div className="modal">
        <h2 className="modal__title">Delete task</h2>
        {error && <div className="flash flash--error">{error}</div>}
        <p className="confirm-text">Are you sure you want to delete <strong>{task.name ?? ''}</strong>? All jobs logged for this task will also be deleted. The photos of the task and of those jobs go with them.</p>
        <div className="modal__actions">
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn btn--danger" onClick={onDelete} disabled={deleting}>
            {deleting ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  )
}

interface DeleteDocumentModalProps {
  equipmentId: number
  file: FileRow
  onCancel: () => void
  /** Called once deleted; the page closes the confirmation and reloads the documents. */
  onDeleted: () => void | Promise<void>
}

/** The confirmation before a document is deleted (doc/gui/photos.md, "Documents"), the shared confirm of the new look. */
function DeleteDocumentModal({ equipmentId, file, onCancel, onDeleted }: DeleteDocumentModalProps) {
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onDelete() {
    if (deleting || !file.name) return
    setDeleting(true)
    setError(null)
    const failure = await deleteDocument(equipmentId, file.name, equipmentApi)
    if (failure !== null) {
      setError(failure)
      setDeleting(false)
      return
    }
    await onDeleted()
  }

  return (
    <ConfirmDialog
      title="Delete file"
      text={deleteDocumentQuestion(file.originalName)}
      error={error}
      busy={deleting}
      onKeep={onCancel}
      onDelete={onDelete}
    />
  )
}
