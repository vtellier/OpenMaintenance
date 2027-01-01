import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, ReactNode } from 'react'
import { EquipmentApi, GroupApi, InterventionApi, TaskApi } from '@generated/api'
import type { EquipmentPhoto } from '@generated/api/models/EquipmentPhoto'
import { apiConfig, uploadConfig } from '@/api/config'
import { AddPhotos, useAddPhotos } from '@/components/AddPhotos'
import { ArrangePhotos } from '@/components/ArrangePhotos'
import { downloadMarkdownFile } from '@/download'
import { CounterQuestionModal } from '@/components/CounterQuestionModal'
import { DocumentRow } from '@/components/DocumentRow'
import { FullInterventionModal } from '@/components/FullInterventionModal'
import { HistoryRow } from '@/components/HistoryRow'
import { LoadFailed } from '@/components/LoadFailed'
import { MainPhotoButton } from '@/components/MainPhotoButton'
import { MainPhotoChooser } from '@/components/MainPhotoChooser'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { FormDialog } from '@/components/FormDialog'
import { Icon } from '@/components/icons'
import { LeaveQuestion } from '@/components/LeaveGuard'
import { ListRow } from '@/components/ListRow'
import { Message } from '@/components/Message'
import { MoreMenu } from '@/components/MoreMenu'
import { PageTopBar } from '@/components/PageTopBar'
import { PhotoViewer } from '@/components/PhotoViewer'
import type { ViewerImage } from '@/components/PhotoViewer'
import { TaskFormModal } from '@/components/TaskFormModal'
import { useLeaveGuard } from '@/hooks/useLeaveGuard'
import { apiToday, today } from '@/lib/calendar-date'
import { signedOutMessage } from '@/lib/format'
import { isDecommissioned, outOfServiceSinceText } from '@/lib/decommissioning'
import {
  aboutRows, allPhotosText, doneBeforeRows, equipmentLoadError, equipmentPageMenu, equipmentThumbnail, hourMeterReadClassName,
  hourMeterReadText, hourMeterReadingText, partIdOfTab, photoGridVisible, showsAllPhotosButton, taskRowSubtitle, taskRowsInOrder,
  taskRowThumbnail,
} from '@/lib/equipmentDetail'
import type { DetailTab } from '@/lib/equipmentDetail'
import { addingDocumentText, deleteDocument, deleteDocumentQuestion, documentViewUrl, uploadDocument } from '@/lib/equipmentDocuments'
import { choosablePhotos, deletePhotoQuestion, deleteSourcedPhoto, equipmentPhotoUploads, mainPhotoLabel, ownPhotos, photoSourceLine, showsArrange, stopUsingMainPhoto, uploadEquipmentPhoto } from '@/lib/equipmentPhoto'
import { shownIcon } from '@/lib/equipmentForm'
import { historyCommentStart } from '@/lib/history'
import { COMMISSIONED_AT_HASH, hasNoReading, lacksCommissioningDate } from '@/lib/incomplete'
import type { InterventionFormSource } from '@/lib/interventionForm'
import { equipmentInterventions, interventionTaskLabel } from '@/lib/interventions'
import { logWorkHref } from '@/lib/logWorkStep1'
import { isReplacement } from '@/lib/meterReplacement'
import type { MenuItem } from '@/lib/menuItems'
import { backHref } from '@/lib/navigation'
import { pastWorkHref } from '@/lib/pastWork'
import { photoAltText, photoThumbnailUrl, setMainPhotoFrom } from '@/lib/photos'
import { isCounterQuestion, stillAsked } from '@/lib/readingDoubt'
import type { ReadingQuestion } from '@/lib/readingDoubt'
import { toEquipmentRow, toFileRow, toGroupRow, toInterventionRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, FileRow, GroupRow, InterventionRow, TaskRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'
import { descriptionParts, taskBackLabel, wasTaskDeleted } from '@/lib/taskPage'
import { buildTasksMarkdown, copyExport, exportedTasks, exportCopyLabel, exportFilename, exportSelectionText, exportShortcuts, selectionFor, shortcutDisabled } from '@/lib/taskExport'
import { timingText } from '@/lib/timingText'

const equipmentApi = new EquipmentApi(apiConfig)
const taskApi = new TaskApi(apiConfig)
const interventionApi = new InterventionApi(apiConfig)
const groupApi = new GroupApi(apiConfig)

/**
 * The equipment page `/s/:slug/equipments/:id` (doc/gui/equipments.md,
 * "Equipment page"): everything about one equipment on one page, with no
 * tabs — its nine parts, one column on a phone, two on a computer (parts 1
 * to 5 on the left, 6 to 9 on the right). The maintenance program lists the
 * task rows, each opening its task page; Done before lists the 6 latest
 * jobs as the History page lists them, each row opening its past-work page;
 * Photos the equipment's own, in their order, then its tasks' and its past
 * work's, the main one labelled, with Add a photo under them; About
 * its metadata. The old tab addresses (`…/history`, `…/documents`,
 * `…/info`) open the page at Done before, Documents and About, the address
 * unchanged. `tab` is the old tab the URL names: '' for the page itself.
 * Adding a task, exporting and the documents stay here; logging moves to the
 * Log work screen and a job's edit and delete to its past-work page; a
 * task's own edit, delete and log-work live on its page. The top bar
 * holds Edit and the ⋯ menu of the rarer actions (Edit, Report, Export
 * tasks, Correct the reading, Hour meter replaced, Delete equipment), each
 * only when it applies. The main photo is set from part 1 (Add its photo
 * when there is none, which opens the chooser when there is a photo to
 * choose) and from the viewer of the Photos part (Use as main photo, Stop
 * using as main photo), each saved at once. Arrange, beside the title Photos,
 * orders the equipment's own.
 */
export function EquipmentDetailPage({ slug, equipmentId, tab }: { slug: string; equipmentId: number; tab: DetailTab }) {
  const [equipment, setEquipment] = useState<EquipmentRow | null>(null)
  // The equipment's tasks, and every task: the intervention form and Done
  // before name an intervention's task from them.
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [allTasks, setAllTasks] = useState<TaskRow[]>([])
  // The equipment's interventions (equipmentInterventions).
  const [interventions, setInterventions] = useState<InterventionRow[]>([])
  // Its photos (its own in their order, then its tasks' and its past work's,
  // newest first) and the space's groups, for the About part's group name.
  const [photos, setPhotos] = useState<EquipmentPhoto[]>([])
  const [groups, setGroups] = useState<GroupRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [addingTask, setAddingTask] = useState(false)
  const [exporting, setExporting] = useState(false)
  // What the last export said: "Copied 2 tasks to the clipboard".
  const [exportNotice, setExportNotice] = useState<string | null>(null)
  // "Task deleted.", when the task page sent the browser here after a delete.
  const [taskDeletedNotice] = useState<string | null>(() => (wasTaskDeleted(window.location.hash) ? i18n._('Task deleted.') : null))

  // What the intervention form is open for; null while it is closed.
  const [formSource, setFormSource] = useState<InterventionFormSource | null>(null)
  // The question an hour-meter replacement leaves about the reading: which
  // counter it is on. The intervention form opens only for a replacement on
  // this page, so an edit's doubt (ReadingDoubtModal) never reaches it.
  const [question, setQuestion] = useState<ReadingQuestion | null>(null)

  const [documents, setDocuments] = useState<FileRow[]>([])
  const [documentsLoaded, setDocumentsLoaded] = useState(false)
  const [documentsError, setDocumentsError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  // How much of the document being uploaded is sent.
  const [uploadProgress, setUploadProgress] = useState<{ sent: number; total: number } | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [deleteDocTarget, setDeleteDocTarget] = useState<FileRow | null>(null)
  // The document image open in the viewer.
  const [viewingDoc, setViewingDoc] = useState<FileRow | null>(null)

  // The photo grid: all the photos once "All N photos" has been asked for,
  // and the stored name of the photo open in the viewer. A job's photo made
  // the main one leaves the list for its copy, which the viewer then follows.
  const [showAllPhotos, setShowAllPhotos] = useState(false)
  const [viewing, setViewing] = useState<{ name: string, copy?: string } | null>(null)
  // One choice of the main photo at a time: two could copy a photo twice.
  const choosingMain = useRef(false)

  // The main photo, set from part 1 (Add its photo), and the viewer's
  // changes, each saved at once.
  const [addingPhoto, setAddingPhoto] = useState(false)
  const [pictureError, setPictureError] = useState<string | null>(null)
  const pictureRef = useRef<HTMLDivElement>(null)
  // Whether "Choose the main photo" is open, and "Arrange the photos".
  const [choosing, setChoosing] = useState(false)
  const [arranging, setArranging] = useState(false)
  // The reason the last photo delete failed, shown in its confirmation.
  const [photoConfirmError, setPhotoConfirmError] = useState<string | null>(null)
  // A refusal in the viewer, e.g. a failed choice of the main photo.
  const [viewerError, setViewerError] = useState<string | null>(null)
  // The message at the bottom, e.g. once a photo is used as the main one.
  const [photoMessage, setPhotoMessage] = useState<string | null>(null)
  // The photo of the grid whose delete is being confirmed, and the delete in
  // flight.
  const [deletePhotoTarget, setDeletePhotoTarget] = useState<EquipmentPhoto | null>(null)
  const [deletingPhoto, setDeletingPhoto] = useState(false)

  // Two reloads can overlap (a save, then a delete before the save's reload
  // has landed), and the older one's response can land last. Each reload
  // counts itself, and only the latest one sets state, so an older response
  // cannot bring back what a newer one removed (#196). Leaving the page counts
  // too, so a reload still in flight when the page goes sets nothing.
  const reloads = useRef(0)
  const documentReloads = useRef(0)

  // Resolves to the equipment loaded, or null when the load failed or was
  // aborted. A reload a newer one has overtaken sets nothing, and resolves to
  // what it loaded all the same. A later success clears an earlier load
  // error, so Try again can bring the page back. Quiet, after a failed write, a
  // failed reload leaves the page, its dialogs and their reason as they are.
  const reload = useCallback(async (signal?: AbortSignal, quiet = false): Promise<EquipmentRow | null> => {
    const call = ++reloads.current
    let fresh: EquipmentRow | null = null
    try {
      // The equipment first, its sub-resources only once it has loaded: on
      // another space's address it is not found, and asking for its photos
      // and tasks too would log 404s the page did not need to make.
      const eq = await equipmentApi.getEquipment({ id: equipmentId }, { signal })
      if (signal?.aborted) return null
      fresh = toEquipmentRow(eq)
      const [ts, invs, allTs, phs, grs] = await Promise.all([
        taskApi.listTasksByEquipment({ equipmentId, today: apiToday() }, { signal }),
        interventionApi.listInterventions({ slug }, { signal }),
        taskApi.listTasks({ slug, today: apiToday() }, { signal }),
        equipmentApi.listEquipmentPhotos({ id: equipmentId }, { signal }),
        groupApi.listGroups({ slug }, { signal }),
      ])
      if (signal?.aborted) return null
      if (call !== reloads.current) return fresh
      setLoadError(null)
      const equipmentTasks = ts.map(toTaskRow)
      setTasks(equipmentTasks)
      // What the last export said no longer matches the tasks.
      setExportNotice(null)
      setAllTasks(allTs.map(toTaskRow))
      setInterventions(equipmentInterventions(invs.map(toInterventionRow), equipmentId, equipmentTasks))
      setPhotos(phs)
      setGroups(grs.map(toGroupRow))
      setEquipment(fresh)
    } catch (err: unknown) {
      if (signal?.aborted || call !== reloads.current || quiet) return null
      setLoadError(equipmentLoadError(err))
    }
    setLoaded(true)
    return fresh
  }, [slug, equipmentId])

  // The documents load apart from the page: an upload reloads them alone.
  // Quiet, a failed reload leaves the list as it is.
  const reloadDocuments = useCallback(async (signal?: AbortSignal, quiet = false) => {
    const call = ++documentReloads.current
    try {
      const files = await equipmentApi.listEquipmentFiles({ equipmentId }, { signal })
      if (signal?.aborted || call !== documentReloads.current) return
      setDocuments(files.map(toFileRow))
      setDocumentsError(null)
    } catch {
      if (signal?.aborted || call !== documentReloads.current || quiet) return
      setDocumentsError(i18n._('Failed to load documents'))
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

  // An old tab address opens the page at its part, the address unchanged:
  // scroll that part into view once the page has loaded.
  const partId = partIdOfTab(tab)
  useEffect(() => {
    if (partId == null || !loaded) return
    document.getElementById(partId)?.scrollIntoView()
  }, [partId, loaded])

  // Add a photo, under the grid.
  const addPhotos = useAddPhotos(equipmentPhotoUploads(equipmentId, equipmentApi), failed => reload(undefined, failed))

  // Leaving asks while a document or a photo uploads. The question shows over
  // a viewer, whose keys do nothing meanwhile.
  const { pendingLeave, leave, keep } = useLeaveGuard(uploading || addingPhoto || addPhotos.adding !== null)

  // ── Tasks ──

  async function onTaskSaved() {
    setAddingTask(false)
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

  // ── Interventions ──

  // Once the replacement is saved: reload, then ask which counter the reading
  // is on, against the reloaded equipment (the one held before, if the reload
  // failed).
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
    setUploadError(failure)
    // Reloaded after a failure too: the answer can be lost once the document
    // is stored (#343). Not when signed out: a read answered 401 leaves the
    // page (#349).
    if (failure !== signedOutMessage()) await reloadDocuments(undefined, failure !== null)
    setUploading(false)
    input.value = ''
  }

  async function onDocumentDeleted() {
    setDeleteDocTarget(null)
    await reloadDocuments()
  }

  // ── The main photo ──

  // Part 1's Add its photo: saved at once on its own route, then the page
  // reloads, which shows the photo where the emoji stood.
  async function onPictureChange(e: ChangeEvent<HTMLInputElement>) {
    // Read before the first await: React clears currentTarget once the
    // handler returns, and emptying the field empties its live FileList.
    const input = e.currentTarget
    const file = input.files?.[0]
    if (!file || addingPhoto) return
    setAddingPhoto(true)
    setPictureError(null)
    const result = await uploadEquipmentPhoto(file, equipmentId, equipmentApi)
    if ('error' in result) setPictureError(result.error)
    else await reload()
    setAddingPhoto(false)
    input.value = ''
  }

  // The viewer's Use as main photo, or Stop using as main photo on the main
  // one (doc/gui/photos.md, "Main photo"). A job's photo is copied, so
  // deleting the original later changes nothing.
  async function onMainPhotoChoice(photo: EquipmentPhoto) {
    if (choosingMain.current) return
    choosingMain.current = true
    let failure: string | null = null
    if (photo.main) {
      failure = await stopUsingMainPhoto(equipmentId, equipmentApi)
    } else {
      const result = await setMainPhotoFrom(`${apiConfig.basePath}/equipments/${equipmentId}/photo`, photo.url)
      if (result.kind === 'error') failure = result.message
      else {
        setViewing(v => (v?.name === photo.name ? { name: photo.name, copy: result.name } : v))
        setPhotoMessage(i18n._('Used as main photo.'))
      }
    }
    setViewerError(failure)
    if (failure === null) await reload()
    choosingMain.current = false
  }

  // The viewer's Delete photo: the photo goes from where it comes from — the
  // equipment's own, a task's or an intervention's.
  async function onPhotoDeleted() {
    const target = deletePhotoTarget
    if (!target || deletingPhoto) return
    setDeletingPhoto(true)
    setPhotoConfirmError(null)
    const failure = await deleteSourcedPhoto(target, { equipments: equipmentApi, tasks: taskApi, interventions: interventionApi })
    setDeletingPhoto(false)
    if (failure !== null) {
      // The reason shows in the confirmation, which stays open, not behind the viewer.
      setPhotoConfirmError(failure)
      return
    }
    if (viewing != null) {
      // The viewer, open on this photo, closes too: pop the history entry it
      // pushed, as its own close ways do.
      history.back()
      setViewing(null)
      setViewerError(null)
    }
    setDeletePhotoTarget(null)
    setPhotoConfirmError(null)
    await reload()
  }

  let content: ReactNode
  let actions: ReactNode
  if (!loaded) content = <p className="page__empty"><Trans id="Loading...">Loading...</Trans></p>
  else if (loadError) content = <LoadFailed message={loadError} onRetry={() => reload()} />
  else if (!equipment) content = <p className="page__empty"><Trans id="Equipment not found.">Equipment not found.</Trans></p>
  else {
    const eq = equipment
    const outOfService = isDecommissioned(eq)
    const noReading = hasNoReading(eq)
    // The equipment has an hour-meter replacement: the hours texts say total.
    const hasReplacement = interventions.some(isReplacement)
    const rows = taskRowsInOrder(tasks, outOfService)
    const doneRows = doneBeforeRows(interventions)
    const editHref = spacePath(slug, '/equipments/' + equipmentId + '/edit')
    const hoursHref = spacePath(slug, '/equipments/' + equipmentId + '/edit/hours')
    const correctHref = spacePath(slug, '/equipments/' + equipmentId + '/edit/hours/correct')
    const deleteHref = spacePath(slug, '/equipments/' + equipmentId + '/delete')
    const commissioningHref = editHref + COMMISSIONED_AT_HASH
    const reportHref = spacePath(slug, '/equipments/' + equipmentId + '/report')
    const historyHref = spacePath(slug, '/history') + '?equipment=' + equipmentId
    const groupName = groups.find(g => g.id === eq.groupId)?.name ?? null
    const notes = descriptionParts(eq.description)
    // The top of the page shows the medium copy (doc/file-storage.md, "Small copies of photos").
    const thumbnail = equipmentThumbnail(eq, 'medium')
    // The photos the grid shows, and the ones the viewer goes through: a
    // missing one has nothing to show full-screen.
    const visiblePhotos = photoGridVisible(photos, showAllPhotos)
    const viewablePhotos = visiblePhotos.filter(p => !p.missing)
    const viewerImages: ViewerImage[] = viewablePhotos.map((p, i) => {
      // A copy made from a job's photo says the job's.
      const line = photoSourceLine(p.copiedFrom ?? p.source)
      return {
        name: p.name, url: p.url, originalName: p.originalName, alt: photoAltText(i, eq.name ?? ''),
        source: line == null ? undefined : {
          text: line.text,
          href: line.taskId != null
            ? spacePath(slug, '/tasks/' + line.taskId)
            : line.interventionId != null ? pastWorkHref(slug, line.interventionId) : undefined,
        },
      }
    })
    const viewerIndex = viewing == null ? -1 : viewablePhotos.findIndex(p => p.name === viewing.name || p.name === viewing.copy)
    const viewedPhoto = viewerIndex >= 0 ? viewablePhotos[viewerIndex] : null
    // The viewer's ⋯ menu: Use as main photo, or Stop using it on the main
    // one, Download, and Delete photo last.
    const viewerMenuItems: MenuItem[] = viewedPhoto == null ? [] : [
      { label: mainPhotoLabel(viewedPhoto), onSelect: () => onMainPhotoChoice(viewedPhoto) },
      { label: i18n._('Download'), href: viewedPhoto.url, download: viewedPhoto.originalName },
      { label: i18n._('Delete photo'), danger: true, onSelect: () => setDeletePhotoTarget(viewedPhoto) },
    ]

    // The top bar: Edit, and the ⋯ menu of the rarer actions, each only
    // when it applies (doc/gui/equipments.md, "Equipment page"; Report and
    // Export tasks only while the equipment has tasks).
    const menuItems: MenuItem[] = equipmentPageMenu(eq, tasks.length > 0).map(entry => {
      switch (entry.action) {
        case 'edit': return { label: entry.label, href: editHref }
        case 'report': return { label: entry.label, href: reportHref }
        case 'export': return { label: entry.label, onSelect: openExport }
        case 'correct': return { label: entry.label, href: correctHref }
        case 'replacement': return { label: entry.label, onSelect: () => setFormSource({ replacement: { equipmentId } }) }
        case 'delete': return { label: entry.label, href: deleteHref, danger: true }
      }
    })
    actions = (
      <>
        <a href={editHref} className="icon-button" aria-label={i18n._('Edit')}><Icon name="edit" /></a>
        <MoreMenu label={i18n._('More actions for {name}', { name: eq.name ?? '' })} items={menuItems} />
      </>
    )

    content = (
      <>
        {taskDeletedNotice && <div className="flash flash--success" role="status">{taskDeletedNotice}</div>}
        {exportNotice && <div className="flash flash--success" role="status">{exportNotice}</div>}
        <div className="equipment-columns">
          <div className="equipment-main">
            {/* Part 1: the picture, with Add its photo when there is none. */}
            <div className="equipment-picture" ref={pictureRef} tabIndex={-1}>
              {thumbnail.kind === 'equipment-photo'
                ? <img src={thumbnail.url} alt={eq.name ?? ''} />
                : <span className="equipment-picture__emoji" aria-hidden="true">{shownIcon(eq.icon)}</span>}
            </div>
            {thumbnail.kind === 'emoji' && (
              <>
                <MainPhotoButton
                  className="photo-add"
                  label={i18n._('Add its photo')}
                  busyLabel={i18n._('Adding...')}
                  busy={addingPhoto}
                  choosable={choosablePhotos(photos).length > 0}
                  onOpen={() => setChoosing(true)}
                  onFile={onPictureChange}
                />
                {pictureError && <div className="flash flash--error">{pictureError}</div>}
              </>
            )}
            {/* Part 2: the name, then the notes, and out of service when it is.
                One block, so the name sits close to its notes (review of #322). */}
            <div>
              <h1>{eq.name}</h1>
              {notes.length > 0 && (
                <p className="equipment-notes">
                  {notes.map(part => (part.href != null
                    ? <a key={part.start} href={part.href}>{part.text}</a>
                    : part.text))}
                </p>
              )}
              {outOfService && <p className="text-muted">{outOfServiceSinceText(eq)}</p>}
            </div>
            {/* Part 3: the hour meter, only when it tracks hours. */}
            {eq.tracksHours && (
              <div className="hour-meter">
                <div>
                  <span className="hour-meter__label"><Trans id="Hour meter">Hour meter</Trans></span>
                  <span className="hour-meter__reading">{hourMeterReadingText(eq, hasReplacement)}</span>
                  {!noReading && <span className={hourMeterReadClassName(eq) || undefined}>{hourMeterReadText(eq)}</span>}
                </div>
                <a href={hoursHref} className="button button--secondary">{noReading ? i18n._('Enter the reading') : i18n._('Update')}</a>
              </div>
            )}
            {/* Parts 4 and 5: the maintenance program, then Report and Export. */}
            <section className="equipment-part">
              <div className="equipment-part__head">
                <div className="equipment-part__title">
                  <h2><Trans>Maintenance program</Trans></h2>
                  <p className="equipment-part__note"><Trans>What the manufacturer asks for, and how often.</Trans></p>
                </div>
                <button type="button" className="button button--secondary" onClick={() => setAddingTask(true)}><Icon name="plus" /><Trans>Add</Trans></button>
              </div>
              {rows.length === 0 ? (
                <>
                  <p className="page__empty"><Trans>Copy the maintenance schedule from its manual: one task per line, with its interval. The app then tells you when each one is due.</Trans></p>
                  <button type="button" className="button button--secondary" onClick={() => setAddingTask(true)}><Trans>Add the first task</Trans></button>
                </>
              ) : (
                <>
                  <div>
                    {rows.map(t => <ProgramTaskRow key={t.id} slug={slug} task={t} equipment={eq} totalHours={hasReplacement} />)}
                  </div>
                  <div className="equipment-program__actions">
                    <a className="button button--secondary" href={reportHref}><Icon name="print" /><Trans id="Report">Report</Trans></a>
                    <button type="button" className="button button--secondary" onClick={openExport}><Trans>Export</Trans></button>
                  </div>
                </>
              )}
            </section>
          </div>
          <div className="equipment-side">
            {/* Part 6: Photos — its own, then its tasks' and its past work's. */}
            <section className="equipment-part" id="photos">
              {showsArrange(photos) ? (
                <div className="equipment-part__head">
                  <h2><Trans>Photos</Trans></h2>
                  <button type="button" className="button button--secondary" onClick={() => setArranging(true)}><Trans>Arrange</Trans></button>
                </div>
              ) : <h2><Trans>Photos</Trans></h2>}
              {photos.length === 0 ? (
                <p className="page__empty"><Trans>No photos yet. Those you add to tasks and past work appear here too.</Trans></p>
              ) : (
                <>
                  <div className="photo-grid">
                    {visiblePhotos.map((p, i) => (
                      <div key={p.name} className="photo-thumb">
                        {p.missing
                          // A photo missing on the server has nothing to show full-screen;
                          // it is deleted from its ⋯ (doc/gui/photos.md, "Photo grid").
                          ? (
                            <>
                              <div className="photo-thumb__missing" title={p.originalName}><Trans id="Photo missing on the server">Photo missing on the server</Trans></div>
                              <MoreMenu
                                label={i18n._('More actions for {name}', { name: p.originalName })}
                                items={[{ label: i18n._('Delete'), danger: true, onSelect: () => { setDeletePhotoTarget(p); setPhotoConfirmError(null) } }]}
                              />
                            </>
                          )
                          : (
                            <button type="button" className="photo-thumb__button" onClick={() => setViewing({ name: p.name })}>
                              <img
                                className="photo-thumb__img"
                                src={photoThumbnailUrl(p.url, 'medium')}
                                alt={photoAltText(i, eq.name ?? '')}
                                data-original-name={p.originalName}
                              />
                            </button>
                          )}
                        {p.main && <span className="photo-thumb__main"><Trans>Main</Trans></span>}
                      </div>
                    ))}
                  </div>
                  {showsAllPhotosButton(photos.length) && !showAllPhotos && (
                    <button type="button" className="button button--secondary" onClick={() => setShowAllPhotos(true)}>{allPhotosText(photos.length)}</button>
                  )}
                </>
              )}
              <AddPhotos {...addPhotos} />
            </section>
            {/* Part 7: Documents. */}
            <section className="equipment-part" id="documents">
              <div className="equipment-part__head">
                <h2><Trans id="Documents">Documents</Trans></h2>
                <label className="button button--secondary">
                  {uploading ? addingDocumentText(uploadProgress) : i18n._('Add a document')}
                  <input type="file" className="visually-hidden" onChange={onUploadChange} disabled={uploading} />
                </label>
              </div>
              {uploadError && <div className="flash flash--error">{uploadError}</div>}
              {!documentsLoaded ? (
                <p className="page__empty"><Trans id="Loading...">Loading...</Trans></p>
              ) : documentsError != null ? (
                <div className="flash flash--error">{documentsError}</div>
              ) : documents.length === 0 ? (
                <p className="page__empty"><Trans>No documents yet. Its manual is a good start.</Trans></p>
              ) : (
                <div className="doc-list">
                  {documents.map(f => <DocumentRow key={f.name} file={f} onOpen={() => setViewingDoc(f)} onDelete={() => setDeleteDocTarget(f)} />)}
                </div>
              )}
            </section>
            {/* Part 8: Done before — the 6 latest jobs, of any kind, with the
                History page's rows (#356): the whole row opens the past-work
                page, where editing and deleting live. */}
            <section className="equipment-part" id="done-before">
              <div className="equipment-part__head">
                <h2><Trans>Done before</Trans></h2>
                <a className="button button--secondary" href={logWorkHref(slug, { taskId: null, equipmentId })}><Trans id="Log work">Log work</Trans></a>
              </div>
              {doneRows.length === 0 ? (
                <p className="page__empty"><Trans>Nothing logged yet.</Trans></p>
              ) : (
                <div>
                  {doneRows.map(inv => (
                    <HistoryRow
                      key={inv.id}
                      inv={inv}
                      title={interventionTaskLabel(inv, allTasks)}
                      subtitle={historyCommentStart(inv.comments)}
                      href={pastWorkHref(slug, inv.id!)}
                    />
                  ))}
                </div>
              )}
              <p className="equipment-part__more"><a href={historyHref}><Trans>See all in the history</Trans></a></p>
            </section>
            {/* Part 9: About. */}
            <section className="equipment-part" id="about">
              <h2><Trans id="equipment.about">About</Trans></h2>
              <div className="facts">
                {aboutRows(eq, groupName, lacksCommissioningDate(tasks), commissioningHref).map(row => (
                  <div key={row.label} className="facts__row">
                    <span>{row.label}</span>
                    {row.value}{row.action != null && <> <a href={row.action.href}>{row.action.label}</a></>}
                  </div>
                ))}
              </div>
            </section>
          </div>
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
        {exporting && (
          <ExportTasksModal
            equipment={eq}
            tasks={rows}
            interventions={interventions}
            onCancel={() => setExporting(false)}
            onExported={onExported}
          />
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
        {question && isCounterQuestion(question) && (
          <CounterQuestionModal question={question} onKeep={() => setQuestion(null)} onSet={onReadingSet} />
        )}
        {choosing && (
          <MainPhotoChooser
            equipmentId={equipmentId}
            equipmentName={eq.name ?? ''}
            photos={photos}
            reload={failed => reload(undefined, failed)}
            onClose={() => setChoosing(false)}
            replacementRef={pictureRef}
          />
        )}
        {arranging && (
          <ArrangePhotos
            equipmentId={equipmentId}
            equipmentName={eq.name ?? ''}
            photos={ownPhotos(photos)}
            reload={failed => reload(undefined, failed)}
            onClose={() => setArranging(false)}
          />
        )}
        {viewedPhoto != null && (
          <PhotoViewer
            images={viewerImages}
            index={viewerIndex}
            onIndexChange={i => { const name = viewablePhotos[i]?.name; setViewing(name == null ? null : { name }) }}
            onClose={() => { setViewing(null); setViewerError(null); setDeletePhotoTarget(null); setPhotoConfirmError(null) }}
            menuItems={viewerMenuItems}
            error={viewerError}
            suspended={deletePhotoTarget !== null || pendingLeave !== null}
          />
        )}
        {deletePhotoTarget && (
          <ConfirmDialog
            title={i18n._('Delete photo')}
            text={deletePhotoQuestion(deletePhotoTarget, photos)}
            overlayClassName="photo-confirm"
            error={photoConfirmError}
            busy={deletingPhoto}
            onKeep={() => { setDeletePhotoTarget(null); setPhotoConfirmError(null) }}
            onDelete={onPhotoDeleted}
          >
            {deletePhotoTarget.missing
              ? <div className="photo-confirm__preview photo-confirm__preview--missing"><Trans id="Photo missing on the server">Photo missing on the server</Trans></div>
              : (
                <img
                  className="photo-confirm__preview"
                  src={deletePhotoTarget.url}
                  alt={photoAltText(visiblePhotos.findIndex(p => p.name === deletePhotoTarget.name), eq.name ?? '')}
                />
              )}
          </ConfirmDialog>
        )}
        {viewingDoc != null && (
          <PhotoViewer
            images={[{ name: viewingDoc.name, url: documentViewUrl(viewingDoc.url), originalName: viewingDoc.originalName }]}
            index={0}
            onIndexChange={() => {}}
            onClose={() => setViewingDoc(null)}
            menuItems={[{ label: i18n._('Download'), href: viewingDoc.url, download: viewingDoc.originalName }]}
            suspended={pendingLeave !== null}
          />
        )}
        <Message text={photoMessage} onExpire={() => setPhotoMessage(null)} />
      </>
    )
  }

  // Where Back leads, and the name of where it leads (navigation.md, "Pages
  // below a section"): the page the equipment was opened from when it was in
  // the app — a search result returns to the results — the list otherwise.
  const listHref = spacePath(slug, '/equipments')
  const back = backHref(document.referrer, window.location.origin, listHref)

  return (
    <section className="page">
      <PageTopBar back={{ href: back, label: taskBackLabel(back, listHref, i18n._('equipment.list', {}, { message: 'Equipment' })) }}>
        {actions}
      </PageTopBar>
      {content}
      {pendingLeave !== null && <LeaveQuestion onLeave={leave} onKeep={keep} />}
    </section>
  )
}

interface ProgramTaskRowProps {
  slug: string
  task: TaskRow
  equipment: EquipmentRow
  /** The equipment has an hour-meter replacement: the hours texts say total. */
  totalHours: boolean
}

/**
 * A task row of the maintenance program (doc/gui/tasks.md, "Task row"): its
 * picture, its name, its interval text — "· set aside" added on a set-aside
 * task — and on the right its timing text. The whole row opens the task
 * page; it carries no button.
 */
function ProgramTaskRow({ slug, task, equipment, totalHours }: ProgramTaskRowProps) {
  // A row keeps the small copy (doc/file-storage.md, "Small copies of photos").
  const thumbnail = taskRowThumbnail(task, equipment, 'small')
  const timing = timingText(task, { totalHours })
  return (
    <ListRow
      href={spacePath(slug, '/tasks/' + task.id)}
      thumbnail={thumbnail.kind === 'emoji'
        ? <span className="list-row__emoji" aria-hidden="true">{shownIcon(equipment.icon)}</span>
        : <img src={thumbnail.url} alt="" />}
      title={task.name ?? ''}
      subtitle={taskRowSubtitle(task)}
      value={timing != null ? <span className={'text-' + timing.color}>{timing.short}</span> : undefined}
    />
  )
}

// ── Modals ──

interface ExportTasksModalProps {
  equipment: EquipmentRow
  /** The equipment's tasks, in the page's order. */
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
  // What the dialog counts and copies: the selected tasks still on the page.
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
    <FormDialog
      title={i18n._('Export tasks')}
      // The export saves nothing: the same selection is passed as the opening
      // and the current values, so closing never asks to leave without saving
      // (doc/gui/tasks.md, "Export dialog": Cancel closes it without copying).
      initialValues={selected}
      values={selected}
      saveLabel={exportCopyLabel(chosen.length)}
      saveDisabled={copying || chosen.length === 0}
      onSave={onCopy}
      onClose={onCancel}
      actionsStart={<span className="export-footer__count">{exportSelectionText(chosen.length)}</span>}
    >
      <div className="export-shortcuts">
        {exportShortcuts().map(({ shortcut, label }) => (
          <button
            key={shortcut}
            type="button"
            className="button button--secondary"
            disabled={shortcutDisabled(shortcut, decommissioned)}
            onClick={() => setSelected(selectionFor(shortcut, tasks))}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="export-list">
        {listed.map(t => {
          // The task's timing text, the same its row shows on the page
          // (doc/gui/tasks.md, "Export dialog"; dashboard.md, "Timing text").
          const timing = timingText(t)
          return (
            <label key={t.id} className="export-task">
              <input
                type="checkbox"
                aria-label={t.name ?? ''}
                checked={selected.includes(t.id)}
                onChange={() => toggle(t.id)}
              />
              <span className="export-task__name">{t.name}</span>
              {timing && <span className={'text-' + timing.color}>{timing.short}</span>}
            </label>
          )
        })}
      </div>
    </FormDialog>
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
      title={i18n._('Delete file')}
      text={deleteDocumentQuestion(file.originalName)}
      error={error}
      busy={deleting}
      onKeep={onCancel}
      onDelete={onDelete}
    />
  )
}
