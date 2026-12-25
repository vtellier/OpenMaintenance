import { useRef } from 'react'
import { LeaveWithoutSaving } from '@/components/LeaveWithoutSaving'
import { useDialogFocus } from '@/hooks/useDialogFocus'
import { useEscapeToClose } from '@/hooks/useEscapeToClose'
import { useLeaveGuard } from '@/hooks/useLeaveGuard'

/**
 * "Leave without saving?" asked for a page: Tab goes round its buttons and
 * Escape answers Keep editing. What it is asked over gives up the keys while it
 * shows.
 */
export function LeaveQuestion({ onLeave, onKeep }: { onLeave: () => void, onKeep: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useDialogFocus(ref)
  useEscapeToClose(true, onKeep)
  return (
    <div ref={ref}>
      <LeaveWithoutSaving onLeave={onLeave} onKeep={onKeep} />
    </div>
  )
}

/**
 * Asks before the page is left while something is not stored yet, a photo or
 * a document uploading (doc/gui/photos.md, "Leaving before a photo is stored"): a
 * link gets "Leave without saving?", and Back, reload and a closed tab get the
 * browser's own asking. A page with a viewer to suspend meanwhile holds the
 * guard itself (useLeaveGuard) and renders LeaveQuestion.
 */
export function LeaveGuard({ unsaved }: { unsaved: boolean }) {
  const { pendingLeave, leave, keep } = useLeaveGuard(unsaved)
  return pendingLeave !== null && <LeaveQuestion onLeave={leave} onKeep={keep} />
}
