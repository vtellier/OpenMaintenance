interface ConfirmPhotoDeleteProps {
  /** The photo to delete: what the confirmation shows. */
  photo: { name: string; originalName: string; url: string; missing: boolean }
  deleting: boolean
  onCancel: () => void
  onDelete: () => void
}

/**
 * "Delete this photo? This can't be undone." (doc/gui/photos.md, "Viewer"),
 * over the form or the page the photo was opened from. A click on its overlay
 * closes it. Over the intervention form it bubbles up and closes the form too
 * (see FullInterventionModal); the task form ignores it (TaskFormModal checks
 * the target).
 */
export function ConfirmPhotoDelete({ photo, deleting, onCancel, onDelete }: ConfirmPhotoDeleteProps) {
  return (
    <div className="modal-overlay photo-confirm" onClick={e => { if (e.target === e.currentTarget) onCancel() }}>
      <div className="modal modal--narrow">
        <h2 className="modal__title">Delete photo</h2>
        {photo.missing
          ? <div className="photo-confirm__preview photo-confirm__preview--missing">Photo missing on the server</div>
          : <img className="photo-confirm__preview" src={photo.url} alt={photo.originalName} />}
        <p className="confirm-text">Delete this photo? This can&apos;t be undone.</p>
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
