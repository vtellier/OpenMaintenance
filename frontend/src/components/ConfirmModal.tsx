interface ConfirmModalProps {
  title: string
  text: string
  /** The button that goes ahead; it is also the dialog's confirm action's name. */
  confirmLabel: string
  /** Shows the confirm button in the danger style. */
  danger?: boolean
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}

/** A question with Cancel and a confirm button, for an action that cannot be taken back. */
export function ConfirmModal({ title, text, confirmLabel, danger = false, busy, onCancel, onConfirm }: ConfirmModalProps) {
  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget && !busy) onCancel() }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="modal__title">{title}</h2>
        <p className="confirm-text">{text}</p>
        <div className="modal__actions">
          <button type="button" className="btn" onClick={onCancel} disabled={busy} autoFocus>Cancel</button>
          <button type="button" className={'btn ' + (danger ? 'btn--danger' : 'btn--accent')} onClick={onConfirm} disabled={busy}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
