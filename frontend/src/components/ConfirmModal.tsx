import { Trans } from '@lingui/react/macro'

interface ConfirmModalProps {
  title: string
  text: string
  /** The button that goes ahead. */
  confirmLabel: string
  /** Shows the confirm button in the danger style. */
  danger: boolean
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}

/** A question with Cancel and a confirm button, for an action on an account or a member of a space. */
export function ConfirmModal({ title, text, confirmLabel, danger, busy, onCancel, onConfirm }: ConfirmModalProps) {
  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget && !busy) onCancel() }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="modal__title">{title}</h2>
        <p className="confirm-text">{text}</p>
        <div className="modal__actions">
          <button type="button" className="button button--secondary" onClick={onCancel} disabled={busy} autoFocus><Trans>Cancel</Trans></button>
          <button type="button" className={'button ' + (danger ? 'button--danger' : 'button--main')} onClick={onConfirm} disabled={busy}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
