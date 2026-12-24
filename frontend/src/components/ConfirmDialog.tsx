import { useEffect, useState } from 'react'
import { useEscapeToClose } from '@/hooks/useEscapeToClose'

interface ConfirmDialogProps {
  title: string
  /** What goes away, and that it cannot be undone. */
  text: string
  busy?: boolean
  onKeep: () => void
  onDelete: () => void
}

// Where the focus was before the dialog opened, read at the first render,
// before the autoFocus of Keep it moves it. Null without a document (a
// server render): there is no focus to give back.
function focusBeforeOpen(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  return document.activeElement instanceof HTMLElement ? document.activeElement : null
}

/**
 * The confirm of the new look (doc/gui/design.md, "Common parts"): it says
 * what goes away and that it cannot be undone. Delete is red — the only
 * place a delete button is red (principle 4) — and Keep it is focused.
 * Escape and a click outside keep the thing.
 */
export function ConfirmDialog({ title, text, busy = false, onKeep, onDelete }: ConfirmDialogProps) {
  const [previousFocus] = useState(focusBeforeOpen)

  // The dialog gives the focus back when it closes.
  useEffect(() => () => previousFocus?.focus(), [previousFocus])

  useEscapeToClose(true, onKeep)

  return (
    <div className="dialog-overlay" onClick={e => { if (e.target === e.currentTarget && !busy) onKeep() }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title}>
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
