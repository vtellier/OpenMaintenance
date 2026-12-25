import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Asks before the page is left while something is unsaved (LogWorkPage,
 * FormDialog, EquipmentEditPage). A link to another page of the app sets `pendingLeave`, and the
 * caller renders "Leave without saving?" for it, answered by `leave` or
 * `keep`. Back, reload and a closed tab get the browser's own asking, which no
 * page can replace. `release` lets the next page load through: a save that
 * succeeded opens its page without asking. `go` opens a page for a button
 * that leaves, as Done: it asks first, like a link. A page left through
 * `release` or `leave` that the browser shows again is loaded anew.
 */
export function useLeaveGuard(unsaved: boolean) {
  const [pendingLeave, setPendingLeave] = useState<string | null>(null)
  const leaveApproved = useRef(false)

  useEffect(() => {
    if (!unsaved) return
    function onBeforeUnload(e: BeforeUnloadEvent) {
      // A Leave the user approved lets the navigation through, once.
      if (leaveApproved.current) {
        leaveApproved.current = false
        return
      }
      e.preventDefault()
      e.returnValue = ''
    }
    function onClickCapture(e: MouseEvent) {
      if (leaveApproved.current || e.defaultPrevented) return
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const target = e.target
      if (!(target instanceof Element)) return
      const link = target.closest('a[href]')
      if (!(link instanceof HTMLAnchorElement)) return
      if (link.target !== '' || link.hasAttribute('download')) return
      const url = new URL(link.href, window.location.href)
      if (url.origin !== window.location.origin) return
      // A hash change on this page unloads nothing; anything else does.
      if (url.pathname === window.location.pathname && url.search === window.location.search
        && url.hash !== window.location.hash) return
      e.preventDefault()
      setPendingLeave(url.pathname + url.search + url.hash)
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('click', onClickCapture, true)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('click', onClickCapture, true)
    }
  }, [unsaved])

  const keep = useCallback(() => setPendingLeave(null), [])
  const release = useCallback(() => {
    leaveApproved.current = true
    // On Back, the browser may show the page it kept, as it was left: the
    // form still on Saving..., or the question still open.
    window.addEventListener('pageshow', e => {
      if (!e.persisted) return
      leaveApproved.current = true
      window.location.reload()
    }, { once: true })
  }, [])

  function go(href: string) {
    if (unsaved) setPendingLeave(href)
    else window.location.href = href
  }

  function leave() {
    if (pendingLeave === null) return
    release()
    window.location.href = pendingLeave
  }

  return { pendingLeave, go, leave, keep, release }
}
