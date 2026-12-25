import { useEffect, useRef, useState, type ReactNode } from 'react'
import { LeaveWithoutSaving } from '@/components/LeaveWithoutSaving'
import { useDialogFocus } from '@/hooks/useDialogFocus'
import { isDirty } from '@/lib/formDialog'

interface FormDialogProps<T> {
  title: string
  /** The values the form opened with, and its current values: closing with changes asks first. */
  initialValues: T
  values: T
  /** The fields of the form. */
  children: ReactNode
  /** The label of the save button, always in view in the actions. */
  saveLabel: string
  /** Extra content at the start of the actions row, before Cancel (the export's count). */
  actionsStart?: ReactNode
  /** The form cannot be saved yet: the save button waits, disabled. */
  saveDisabled?: boolean
  onSave: () => void
  /** A save is running: the fields are locked and the form cannot be closed. */
  saving?: boolean
  onClose: () => void
}

/**
 * The form of the new look (doc/gui/design.md, "Common parts"): a dialog on
 * a computer, a full-screen sheet on a phone (the dialog--sheet classes),
 * with Save always in view — the body scrolls, the actions do not. Closing
 * it with changes asks first: "Leave without saving?". While it saves, the
 * fields are locked and it cannot be closed. The dialog takes the
 * focus and keeps it inside, closes with Escape and gives the focus back.
 */
export function FormDialog<T>({
  title,
  initialValues,
  values,
  children,
  saveLabel,
  actionsStart,
  saveDisabled = false,
  onSave,
  saving = false,
  onClose,
}: FormDialogProps<T>) {
  const [confirmingLeave, setConfirmingLeave] = useState(false)
  const overlayRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  useDialogFocus(overlayRef)

  // A leave question open when a save starts has nothing left to ask.
  if (saving && confirmingLeave) setConfirmingLeave(false)

  function requestClose() {
    if (saving) return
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

  // The dialog takes the focus, and takes it back when the leave question
  // closes — unless a field of the form already holds it (its autoFocus).
  useEffect(() => {
    if (!confirmingLeave && !panelRef.current?.contains(document.activeElement)) panelRef.current?.focus()
  }, [confirmingLeave])

  return (
    <div
      ref={overlayRef}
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
        <div className="dialog__body" inert={saving}>{children}</div>
        <div className="dialog__actions">
          {actionsStart}
          <button type="button" className="button button--text" onClick={requestClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="button button--main" onClick={onSave} disabled={saving || saveDisabled}>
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
