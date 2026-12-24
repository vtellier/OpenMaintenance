import { useEffect, useRef, useState, type ReactNode } from 'react'
import { LeaveWithoutSaving } from '@/components/LeaveWithoutSaving'
import { isDirty } from '@/lib/formDialog'

interface FormDialogProps {
  title: string
  /** The values the form opened with, and its current values: closing with changes asks first. */
  initialValues: unknown
  values: unknown
  /** The fields of the form. */
  children: ReactNode
  /** The label of the save button, always in view in the actions. */
  saveLabel: string
  onSave: () => void
  saving?: boolean
  onClose: () => void
}

// Where the focus was before the dialog opened, read at the first render.
// Null without a document (a server render): there is no focus to give back.
function focusBeforeOpen(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  return document.activeElement instanceof HTMLElement ? document.activeElement : null
}

/**
 * The form of the new look (doc/gui/design.md, "Common parts"): a dialog on
 * a computer, a full-screen sheet on a phone (the dialog--sheet classes),
 * with Save always in view — the body scrolls, the actions do not. Closing
 * it with changes asks first: "Leave without saving?". The dialog takes the
 * focus, closes with Escape and gives the focus back.
 */
export function FormDialog({
  title,
  initialValues,
  values,
  children,
  saveLabel,
  onSave,
  saving = false,
  onClose,
}: FormDialogProps) {
  const [confirmingLeave, setConfirmingLeave] = useState(false)
  const [previousFocus] = useState(focusBeforeOpen)
  const panelRef = useRef<HTMLDivElement>(null)

  function requestClose() {
    if (isDirty(initialValues, values)) setConfirmingLeave(true)
    else onClose()
  }

  // Escape closes the leave question first, then the form.
  const requestCloseRef = useRef(requestClose)
  useEffect(() => {
    requestCloseRef.current = requestClose
  })
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      if (confirmingLeave) setConfirmingLeave(false)
      else requestCloseRef.current()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [confirmingLeave])

  // The dialog takes the focus, takes it back when the leave question
  // closes, and gives it back when the dialog closes.
  useEffect(() => {
    if (!confirmingLeave) panelRef.current?.focus()
  }, [confirmingLeave])
  useEffect(() => () => previousFocus?.focus(), [previousFocus])

  return (
    <div
      className="dialog-overlay dialog-overlay--sheet"
      onClick={e => { if (e.target === e.currentTarget) requestClose() }}
    >
      <div
        className="dialog dialog--sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={panelRef}
        tabIndex={-1}
      >
        <h2 className="dialog__title">{title}</h2>
        <div className="dialog__body">{children}</div>
        <div className="dialog__actions">
          <button type="button" className="button button--text" onClick={requestClose}>
            Cancel
          </button>
          <button type="button" className="button button--main" onClick={onSave} disabled={saving}>
            {saving ? 'Saving...' : saveLabel}
          </button>
        </div>
      </div>
      {confirmingLeave && (
        <LeaveWithoutSaving onLeave={onClose} onKeep={() => setConfirmingLeave(false)} />
      )}
    </div>
  )
}
