import { i18n } from '@lingui/core'
import { useRef, type ReactNode, type RefObject } from 'react'
import { useDialogFocus } from '@/hooks/useDialogFocus'
import { useEscapeToClose } from '@/hooks/useEscapeToClose'

interface ConfirmDialogProps {
  title: string
  /** What goes away, and that it cannot be undone. */
  text: string
  /** Extra classes on the overlay, e.g. to stack it over the photo viewer. */
  overlayClassName?: string
  /** What goes away, shown between the text and the actions (a photo's preview). */
  children?: ReactNode
  /** The reason the delete failed, shown in the dialog, which stays open. */
  error?: string | null
  busy?: boolean
  /** The word of the red button, when it is not a delete (Revoke). */
  confirmLabel?: string
  /** Takes the focus at the close when what had it is gone, as a revoked row's
   * button is (useDialogFocus). */
  replacementRef?: RefObject<HTMLElement | null>
  onKeep: () => void
  onDelete: () => void
}

/**
 * The confirm of the new look (doc/gui/design.md, "Common parts"): it says
 * what goes away and that it cannot be undone. Delete is red — the only
 * place a delete button is red (principle 4) — and Keep it is focused.
 * Escape and a click outside keep the thing, except while the delete runs.
 * The dialog keeps the focus inside and gives it back.
 */
export function ConfirmDialog({ title, text, overlayClassName, children, error, busy = false, confirmLabel, replacementRef, onKeep, onDelete }: ConfirmDialogProps) {
  const overlayRef = useRef<HTMLDivElement>(null)
  useDialogFocus(overlayRef, true, replacementRef)
  // While the delete runs, nothing closes the dialog.
  useEscapeToClose(!busy, onKeep)

  return (
    <div
      ref={overlayRef}
      className={overlayClassName ? `dialog-overlay ${overlayClassName}` : 'dialog-overlay'}
      onClick={e => { if (e.target === e.currentTarget && !busy) onKeep() }}
    >
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <h2 className="dialog__title">{title}</h2>
        <p className="dialog__text">{text}</p>
        {children}
        {error && <div className="flash flash--error">{error}</div>}
        <div className="dialog__actions">
          <button type="button" className="button button--danger" onClick={onDelete} disabled={busy}>
            {confirmLabel ?? i18n._('Delete')}
          </button>
          <button type="button" className="button button--secondary" onClick={onKeep} disabled={busy} autoFocus>
            {i18n._('Keep it')}
          </button>
        </div>
      </div>
    </div>
  )
}
