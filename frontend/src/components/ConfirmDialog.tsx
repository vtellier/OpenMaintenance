import { useRef } from 'react'
import { useDialogFocus } from '@/hooks/useDialogFocus'
import { useEscapeToClose } from '@/hooks/useEscapeToClose'

interface ConfirmDialogProps {
  title: string
  /** What goes away, and that it cannot be undone. */
  text: string
  busy?: boolean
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
export function ConfirmDialog({ title, text, busy = false, onKeep, onDelete }: ConfirmDialogProps) {
  const overlayRef = useRef<HTMLDivElement>(null)
  useDialogFocus(overlayRef)
  // While the delete runs, nothing closes the dialog.
  useEscapeToClose(!busy, onKeep)

  return (
    <div ref={overlayRef} className="dialog-overlay" onClick={e => { if (e.target === e.currentTarget && !busy) onKeep() }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <h2 className="dialog__title">{title}</h2>
        <p className="dialog__text">{text}</p>
        <div className="dialog__actions">
          <button type="button" className="button button--danger" onClick={onDelete} disabled={busy}>
            Delete
          </button>
          <button type="button" className="button button--secondary" onClick={onKeep} disabled={busy} autoFocus>
            Keep it
          </button>
        </div>
      </div>
    </div>
  )
}
