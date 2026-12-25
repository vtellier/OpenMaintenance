import { LeaveWithoutSaving } from '@/components/LeaveWithoutSaving'
import { useEscapeToClose } from '@/hooks/useEscapeToClose'
import { useLeaveGuard } from '@/hooks/useLeaveGuard'

/**
 * Asks before the page is left while something is not stored yet, a photo or
 * a document uploading (doc/gui/photos.md, "Leaving before a photo is stored"): a
 * link gets "Leave without saving?", where Escape answers Keep editing, and
 * Back, reload and a closed tab get the browser's own asking.
 */
export function LeaveGuard({ unsaved }: { unsaved: boolean }) {
  const { pendingLeave, leave, keep } = useLeaveGuard(unsaved)
  useEscapeToClose(pendingLeave !== null, keep)
  return pendingLeave !== null && <LeaveWithoutSaving onLeave={leave} onKeep={keep} />
}
