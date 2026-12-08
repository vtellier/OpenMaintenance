import { useEffect } from 'react'

/**
 * Calls `close` when Escape is pressed while `open`: the switcher's menu and a
 * member's menu (a click outside closes them through their backdrop).
 */
export function useEscapeToClose(open: boolean, close: () => void): void {
  useEffect(() => {
    if (!open) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, close])
}
