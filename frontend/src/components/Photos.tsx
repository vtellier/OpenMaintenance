import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, ReactNode } from 'react'
import { InterventionApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { Icon } from '@/components/icons'
import { addingText, deletePhoto, interventionPhotos, photoThumbnailUrl, taskPhotos, uploadPhotos } from '@/lib/photos'
import { toFileRow } from '@/lib/rows'
import type { FileRow } from '@/lib/rows'

const interventionApi = new InterventionApi(apiConfig)
const taskApi = new TaskApi(apiConfig)

interface PhotosProps {
  /** Whose photos: a saved intervention's or a saved task's. */
  owner: 'intervention' | 'task'
  /** The id of that intervention or task. */
  ownerId: number
}

/**
 * The photos of a saved intervention or task, in its form: the grid of
 * thumbnails (the server's small copies), "Add a photo" under it, several
 * chosen at once with their progress, each refusal with its reason under the
 * grid, and a full-screen viewer (doc/gui/photos.md, "Photo grid"). The two
 * owners differ only by the API the photos go through. Each change is saved at
 * once, whatever the form's Save or Cancel, so the section says so. Its state
 * is its own, dropped when the form closes.
 */
export function Photos({ owner, ownerId }: PhotosProps) {
  const photoOwner = useMemo(
    () => (owner === 'task' ? taskPhotos(ownerId, taskApi) : interventionPhotos(ownerId, interventionApi)),
    [owner, ownerId],
  )
  const [photos, setPhotos] = useState<FileRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The reason of each photo the last choice refused, under the grid.
  const [refusals, setRefusals] = useState<string[]>([])
  // The uploads of the choice in flight: how many are saved, how many were picked.
  const [adding, setAdding] = useState<{ saved: number; total: number } | null>(null)
  // The stored name of the photo being deleted.
  const [deletingName, setDeletingName] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<FileRow | null>(null)
  const [viewing, setViewing] = useState<FileRow | null>(null)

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
      setError('Failed to load photos')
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

  async function onUploadChange(e: ChangeEvent<HTMLInputElement>) {
    // Read before the first await: React clears currentTarget once the
    // handler returns, and emptying the field empties its live FileList.
    const input = e.currentTarget
    const files = input.files ? Array.from(input.files) : []
    if (adding !== null || files.length === 0) return
    setAdding({ saved: 0, total: files.length })
    setRefusals([])
    setError(null)
    // A refusal does not stop the others of the same choice: each keeps its
    // reason, shown under the grid.
    const reasons = await uploadPhotos(files, photoOwner, (saved, total) => setAdding({ saved, total }))
    setAdding(null)
    setRefusals(reasons)
    if (reasons.length < files.length) await reload()
    input.value = ''
  }

  async function onConfirmDelete() {
    const f = confirmDelete
    if (!f || deletingName != null) return
    setDeletingName(f.name)
    setError(null)
    const failure = await deletePhoto(f.name, photoOwner)
    setDeletingName(null)
    if (failure !== null) {
      setError(failure)
      return
    }
    if (viewing?.name === f.name) setViewing(null)
    setConfirmDelete(null)
    await reload()
  }

  let content: ReactNode
  if (!loaded) content = <p className="photo-empty">Loading...</p>
  else if (photos.length === 0) content = <p className="photo-empty">No photos yet.</p>
  else {
    content = (
      <div className="photo-grid">
        {photos.map(f => (
          <div key={f.name} className="photo-thumb">
            {f.missing
              // A photo missing on the server has nothing to show full-screen (#122).
              ? <div className="photo-thumb__missing" title={f.originalName}>Photo missing on the server</div>
              : <img className="photo-thumb__img" src={photoThumbnailUrl(f.url)} alt={f.originalName} onClick={() => setViewing(f)} />}
            <button className="photo-thumb__del" title="Delete photo" onClick={() => setConfirmDelete(f)} disabled={deletingName === f.name}>×</button>
          </div>
        ))}
      </div>
    )
  }

  return (
    <>
      <div className="photo-section">
        <label className="form-field__label">Photos <span className="photo-section__note">saved immediately</span></label>
        {error && <div className="flash flash--error">{error}</div>}
        {content}
        {refusals.map((reason, i) => <div key={`${i}-${reason}`} className="flash flash--error">{reason}</div>)}
        <label className="photo-add">
          <Icon name="plus" />
          {adding === null ? 'Add a photo' : addingText(adding)}
          <input type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={onUploadChange} disabled={adding !== null} />
        </label>
      </div>
      {confirmDelete && (
        <ConfirmPhotoDelete
          photo={confirmDelete}
          deleting={deletingName === confirmDelete.name}
          onCancel={() => setConfirmDelete(null)}
          onDelete={onConfirmDelete}
        />
      )}
      {viewing && (
        <div className="photo-viewer" onClick={e => { if (e.target === e.currentTarget) setViewing(null) }}>
          <img className="photo-viewer__img" src={viewing.url} alt={viewing.originalName} />
        </div>
      )}
    </>
  )
}

interface ConfirmPhotoDeleteProps {
  photo: FileRow
  deleting: boolean
  onCancel: () => void
  onDelete: () => void
}

/**
 * "Delete this photo?", over the intervention or task form. A click on its overlay
 * closes it. Over the intervention form it bubbles up and closes the form too (see
 * FullInterventionModal); the task form ignores it (TaskFormModal checks the target).
 */
function ConfirmPhotoDelete({ photo, deleting, onCancel, onDelete }: ConfirmPhotoDeleteProps) {
  return (
    <div className="modal-overlay photo-confirm" onClick={e => { if (e.target === e.currentTarget) onCancel() }}>
      <div className="modal modal--narrow">
        <h2 className="modal__title">Delete photo</h2>
        {photo.missing
          ? <div className="photo-confirm__preview photo-confirm__preview--missing">Photo missing on the server</div>
          : <img className="photo-confirm__preview" src={photo.url} alt={photo.originalName} />}
        <p className="confirm-text">Delete this photo? This cannot be undone.</p>
        <div className="modal__actions">
          <button className="btn" onClick={onCancel} disabled={deleting}>Cancel</button>
          <button className="btn btn--danger" onClick={onDelete} disabled={deleting}>
            {deleting ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  )
}
