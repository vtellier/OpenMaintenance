import { useEffect, useState, type RefObject } from 'react'
import { tabTarget } from '@/lib/dialogFocus'

const DIALOGS = '[role="dialog"], [role="alertdialog"]'
const CONTROLS = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

// Where the focus was before the dialog opened, read at the first render,
// before an autoFocus moves it. Null without a document (a server render):
// there is no focus to give back.
function focusBeforeOpen(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  return document.activeElement instanceof HTMLElement ? document.activeElement : null
}

/**
 * The focus of a dialog (FormDialog, ConfirmDialog, PhotoViewer): Tab goes
 * round its controls, and closing it gives the focus back. `overlayRef` is
 * the element around the dialog — or the dialog itself, as the photo
 * viewer's root is; a question nested in it, the last one, takes the keys.
 * The dialog itself needs a tabIndex of -1. `active` is false while another
 * dialog is over this one: its keys then do nothing. When what had the focus
 * is gone at the close, `replacementRef` takes it: itself when it has a
 * tabIndex, its first control otherwise.
 */
export function useDialogFocus(overlayRef: RefObject<HTMLElement | null>, active = true, replacementRef?: RefObject<HTMLElement | null>): void {
  const [previousFocus] = useState(focusBeforeOpen)

  useEffect(() => {
    if (!active) return
    const overlay = overlayRef.current
    const replacement = replacementRef?.current
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Tab' || !overlay) return
      const dialogs = Array.from(overlay.querySelectorAll<HTMLElement>(DIALOGS))
      if (overlay.matches(DIALOGS)) dialogs.unshift(overlay)
      const dialog = dialogs.pop()
      if (!dialog) return
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>(CONTROLS)).filter(el => el.getClientRects().length > 0)
      const target = tabTarget(controls.length, controls.indexOf(document.activeElement as HTMLElement), e.shiftKey)
      if (target === null) return
      e.preventDefault()
      ;(target < 0 ? dialog : controls[target]).focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      // Still in the page: StrictMode's rehearsal, not a close.
      if (overlay?.isConnected) return
      if (previousFocus?.isConnected) return previousFocus.focus()
      ;(replacement?.matches('[tabindex]') ? replacement : replacement?.querySelector<HTMLElement>(CONTROLS))?.focus()
    }
  }, [overlayRef, previousFocus, active, replacementRef])
}
