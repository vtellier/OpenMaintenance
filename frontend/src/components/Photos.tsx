import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { InterventionApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { AddPhotos, useAddPhotos } from '@/components/AddPhotos'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { LeaveGuard } from '@/components/LeaveGuard'
import { Message } from '@/components/Message'
import { MoreMenu } from '@/components/MoreMenu'
import { PhotoViewer } from '@/components/PhotoViewer'
import type { ViewerImage } from '@/components/PhotoViewer'
import { deletePhoto, interventionPhotos, photoAltText, photoThumbnailUrl, setMainPhotoFrom, taskPhotos } from '@/lib/photos'
import { toFileRow } from '@/lib/rows'
import type { FileRow } from '@/lib/rows'
import type { MenuItem } from '@/lib/menuItems'

const interventionApi = new InterventionApi(apiConfig)
const taskApi = new TaskApi(apiConfig)

interface PhotosProps {
  /** Whose photos: a saved intervention's or a saved task's. */
  owner: 'intervention' | 'task'
  /** The id of that intervention or task. */
  ownerId: number
  /** What the photos belong to, for their alt text (doc/gui/design.md, "Accessibility"). */
  ownerName: string
  /** The equipment the photos belong to: the viewer's ⋯ can then make one its main photo. */
  equipmentId?: number
}

/**
 * The photos of a saved intervention or task, in its form: the grid of
 * thumbnails (the server's small copies), "Add a photo" under it, several
 * chosen at once with their progress, each refusal with its reason under the
 * grid, and the full-screen viewer with its ⋯ menu (doc/gui/photos.md,
 * "Photo grid" and "Viewer"). The two owners differ only by the API the
 * photos go through. Each change is saved at once, whatever the form's Save
 * or Cancel. Its state is its own, dropped when the form closes. The grid
 * has no label of its own on the task page; on the past-work page it sits
 * under the plain title "Photos" (doc/gui/photos.md, "Photo grid").
 */
export function Photos({ owner, ownerId, ownerName, equipmentId }: PhotosProps) {
  const photoOwner = useMemo(
    () => (owner === 'task' ? taskPhotos(ownerId, taskApi) : interventionPhotos(ownerId, interventionApi)),
    [owner, ownerId],
  )
  const [photos, setPhotos] = useState<FileRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The stored name of the photo being deleted.
  const [deletingName, setDeletingName] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<FileRow | null>(null)
  // The reason the last delete failed, shown in the confirmation.
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const [viewing, setViewing] = useState<FileRow | null>(null)
  // A refusal in the viewer, e.g. a failed choice of the main photo.
  const [viewerError, setViewerError] = useState<string | null>(null)
  // The message at the bottom, e.g. once a photo is used as the main one.
  const [message, setMessage] = useState<string | null>(null)

  // Two reloads can overlap, and the older one's response can land last. Each
  // reload counts itself, and only the latest one sets state; leaving the section
  // counts too, so a reload still in flight when it goes sets nothing (#214,
  // as on Equipment detail, #196).
  const reloads = useRef(0)

  const reload = useCallback(async (signal?: AbortSignal) => {
    const call = ++reloads.current
    try {
      const files = await photoOwner.list({ signal })
      if (signal?.aborted || call !== reloads.current) return
      setPhotos(files.map(toFileRow))
      setError(null)
    } catch {
      if (signal?.aborted || call !== reloads.current) return
      setError(i18n._('Failed to load photos'))
    }
    setLoaded(true)
  }, [photoOwner])

  useEffect(() => {
    const controller = new AbortController()
    reload(controller.signal)
    return () => {
      controller.abort()
      reloads.current += 1
    }
  }, [reload])

  const addPhotos = useAddPhotos(photoOwner, () => reload())

  async function onConfirmDelete() {
    const f = confirmDelete
    if (!f || deletingName != null) return
    setDeletingName(f.name)
    setConfirmError(null)
    const failure = await deletePhoto(f.name, photoOwner)
    setDeletingName(null)
    if (failure !== null) {
      // The reason shows in the confirmation, which stays open, not behind the viewer.
      setConfirmError(failure)
      return
    }
    if (viewing?.name === f.name) {
      // The viewer closes too: pop the history entry it pushed, as its own
      // close ways do.
      history.back()
      setViewing(null)
      setViewerError(null)
    }
    setConfirmDelete(null)
    await reload()
  }

  /** The photos the viewer goes through: a missing one has nothing to show. */
  const viewable = photos.filter(f => !f.missing)
  const viewerImages: ViewerImage[] = viewable.map(f => ({
    name: f.name,
    url: f.url,
    originalName: f.originalName,
    alt: photoAltText(photos.findIndex(p => p.name === f.name), ownerName),
  }))
  const viewerIndex = viewing == null ? -1 : viewable.findIndex(f => f.name === viewing.name)

  // The equipment has its own copy: choosing the same photo again uses it
  // (doc/gui/photos.md, "Main photo"), so this is offered on every photo here.
  async function onUseAsMainPhoto() {
    if (equipmentId == null || viewing == null) return
    const result = await setMainPhotoFrom(`${apiConfig.basePath}/equipments/${equipmentId}/photo`, viewing.url)
    if (result.kind === 'error') {
      setViewerError(result.message)
      return
    }
    setViewerError(null)
    setMessage(i18n._('Used as main photo.'))
  }

  // The viewer's ⋯ menu, re-made on every render so Download and Delete photo
  // follow the photo being viewed.
  const viewerMenuItems: MenuItem[] | undefined = viewing == null ? undefined : [
    ...(equipmentId != null ? [{ label: i18n._('Use as main photo'), onSelect: onUseAsMainPhoto }] : []),
    { label: i18n._('Download'), href: viewing.url, download: viewing.originalName },
    { label: i18n._('Delete photo'), danger: true, onSelect: () => setConfirmDelete(viewing) },
  ]

  let content: ReactNode
  if (!loaded) content = <p className="photo-empty"><Trans id="Loading...">Loading...</Trans></p>
  else if (photos.length === 0) content = <p className="photo-empty"><Trans>No photos yet.</Trans></p>
  else {
    content = (
      <div className="photo-grid">
        {photos.map((f, i) => (
          <div key={f.name} className="photo-thumb">
            {f.missing
              // A photo missing on the server has nothing to show full-screen
              // (#122); it is deleted from its ⋯ (doc/gui/photos.md, "Photo grid").
              ? (
                <>
                  <div className="photo-thumb__missing" title={f.originalName}><Trans id="Photo missing on the server">Photo missing on the server</Trans></div>
                  <MoreMenu
                    label={i18n._('More actions for {name}', { name: f.originalName })}
                    items={[{ label: i18n._('Delete'), danger: true, onSelect: () => setConfirmDelete(f) }]}
                  />
                </>
              )
              : (
                <button type="button" className="photo-thumb__button" onClick={() => setViewing(f)}>
                  {/* A grid shows the medium copy (doc/file-storage.md, "Small copies of photos"). */}
                  <img className="photo-thumb__img" src={photoThumbnailUrl(f.url, 'medium')} alt={photoAltText(i, ownerName)} data-original-name={f.originalName} />
                </button>
              )}
          </div>
        ))}
      </div>
    )
  }

  // On the task page, with no photo, the section shows only "Add a photo":
  // neither a title nor its empty text (doc/gui/tasks.md, "Task page").
  const bareAdd = owner === 'task' && loaded && photos.length === 0

  return (
    <>
      <div className="photo-section">
        {owner === 'intervention' && <h2><Trans>Photos</Trans></h2>}
        {error && <div className="flash flash--error">{error}</div>}
        {!bareAdd && content}
        <AddPhotos {...addPhotos} />
      </div>
      {confirmDelete && (
        <ConfirmDialog
          title={i18n._('Delete photo')}
          text={i18n._('Delete this photo? This can\'t be undone.')}
          overlayClassName="photo-confirm"
          error={confirmError}
          busy={deletingName === confirmDelete.name}
          onKeep={() => { setConfirmDelete(null); setConfirmError(null) }}
          onDelete={onConfirmDelete}
        >
          {confirmDelete.missing
            ? <div className="photo-confirm__preview photo-confirm__preview--missing"><Trans id="Photo missing on the server">Photo missing on the server</Trans></div>
            : <img className="photo-confirm__preview" src={confirmDelete.url} alt={photoAltText(photos.findIndex(p => p.name === confirmDelete.name), ownerName)} />}
        </ConfirmDialog>
      )}
      {viewing != null && viewerIndex >= 0 && (
        <PhotoViewer
          images={viewerImages}
          index={viewerIndex}
          onIndexChange={i => setViewing(viewable[i] ?? null)}
          // Closing the viewer closes its confirmation too: Back must not
          // leave the confirm open over a closed viewer.
          onClose={() => { setViewing(null); setViewerError(null); setConfirmDelete(null); setConfirmError(null) }}
          menuItems={viewerMenuItems}
          error={viewerError}
          suspended={confirmDelete !== null}
        />
      )}
      <Message text={message} onExpire={() => setMessage(null)} />
      <LeaveGuard unsaved={addPhotos.adding !== null} />
    </>
  )
}
