import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { TouchEvent } from 'react'
import { Icon } from '@/components/icons'
import { MoreMenu } from '@/components/MoreMenu'
import { useDialogFocus } from '@/hooks/useDialogFocus'
import { swipeStep, viewerPositionText } from '@/lib/photos'
import type { MenuItem } from '@/lib/menuItems'

/** One photo the viewer shows full screen: the original, not a small copy. */
export interface ViewerImage {
  /** The stored name, which keys the photo in its grid. */
  name: string
  /** The address of the original photo. */
  url: string
  originalName: string
  /**
   * The alt text: what the photo belongs to (doc/gui/design.md,
   * "Accessibility"). Falls back to the file name when absent, as for a
   * document opened in the viewer.
   */
  alt?: string
  /**
   * Where the photo comes from, as the viewer says it on an equipment's page
   * (doc/gui/photos.md, "Viewer"): plain text, or a link opening the page it
   * comes from. Absent when there is nothing to say.
   */
  source?: { text: string; href?: string }
}

interface PhotoViewerProps {
  /** The photos to go through, in their grid's order. */
  images: ReadonlyArray<ViewerImage>
  /** The viewed one. */
  index: number
  onIndexChange: (index: number) => void
  /** Called when the viewer closes, however it closes. */
  onClose: () => void
  /** The ⋯ menu's items, Delete photo last when there is one. */
  menuItems?: ReadonlyArray<MenuItem>
  /** A refusal to show at the top, e.g. a failed choice of the main photo. */
  error?: string | null
  /** When true, a dialog of the page is over the viewer: its keys do nothing. */
  suspended?: boolean
}

/**
 * The full-screen viewer (doc/gui/photos.md, "Viewer"): the original photo on
 * a dark background, Previous and Next, the arrow keys and a swipe to go
 * through the grid's photos, "2 of 5" for where it is, where the photo comes
 * from when the page says it, a double click to zoom
 * (a phone also pinches, the page's own zoom), and its ⋯ menu. Close, Escape,
 * a click beside the photo or Back on a phone close it; the page underneath
 * never moved, so it is at the same place.
 *
 * Back on a phone closes the viewer because opening it pushes a history
 * entry, which Back pops; every other way of closing pops it too, so no dead
 * entry is left behind.
 */
export function PhotoViewer({ images, index, onIndexChange, onClose, menuItems, error, suspended = false }: PhotoViewerProps) {
  const current = images[index]
  const [zoomed, setZoomed] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const overlayRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLDivElement>(null)
  const closeRequested = useRef(false)
  const swipedAt = useRef(0)
  const touchStart = useRef<{ x: number, y: number } | null>(null)

  // The dialog takes the focus when it opens, keeps Tab inside it and gives
  // it back when it closes (doc/gui/design.md, "Accessibility"). While a
  // dialog of the page is over the viewer, its keys do nothing.
  useDialogFocus(overlayRef, !suspended)
  useEffect(() => {
    overlayRef.current?.focus()
  }, [])

  const requestClose = useCallback(() => {
    if (closeRequested.current) return
    closeRequested.current = true
    history.back()
  }, [])

  // The latest onClose, read through a ref: the call sites pass an inline
  // arrow, and a new one on every render must not re-run the effect below.
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  // Back on a phone closes the viewer because opening it pushed one history
  // entry, which Back pops. The entry is pushed once, on mount: the ref keeps
  // StrictMode's rehearsal (effect, cleanup, effect) from pushing a second.
  const pushed = useRef(false)
  useEffect(() => {
    if (!pushed.current) {
      pushed.current = true
      history.pushState({ photoViewer: true }, '')
    }
    const onPopState = () => onCloseRef.current()
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  // A new photo starts unzoomed.
  useEffect(() => setZoomed(false), [index])

  // A zoomed photo starts centered in its frame, and pans by scrolling.
  useEffect(() => {
    if (!zoomed) return
    const main = mainRef.current
    if (!main) return
    main.scrollLeft = (main.scrollWidth - main.clientWidth) / 2
    main.scrollTop = (main.scrollHeight - main.clientHeight) / 2
  }, [zoomed, index])

  const go = useCallback((to: number) => {
    if (to >= 0 && to < images.length) onIndexChange(to)
  }, [images.length, onIndexChange])

  useEffect(() => {
    if (suspended) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        // The ⋯ menu closes itself on Escape; the viewer stays.
        if (!menuOpen) requestClose()
      } else if (e.key === 'ArrowLeft') go(index - 1)
      else if (e.key === 'ArrowRight') go(index + 1)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [suspended, menuOpen, requestClose, go, index])

  if (!current) return null

  function onTouchStart(e: TouchEvent) {
    if (e.touches.length === 1) touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }

  function onTouchEnd(e: TouchEvent) {
    const start = touchStart.current
    touchStart.current = null
    if (!start || suspended) return
    // A horizontal swipe goes to the next or the previous photo; while the
    // photo is zoomed the drag pans it instead (lib/photos' swipeStep).
    const step = swipeStep(e.changedTouches[0].clientX - start.x, e.changedTouches[0].clientY - start.y, zoomed)
    if (step !== 0) {
      swipedAt.current = Date.now()
      go(index + step)
    }
  }

  const position = viewerPositionText(index, images.length)

  return (
    <div ref={overlayRef} className="photo-viewer" role="dialog" aria-modal="true" aria-label={current.alt ?? current.originalName} tabIndex={-1}>
      <div className="photo-viewer__header">
        <span className="photo-viewer__position">{position ?? ''}</span>
        {current.source != null && (
          current.source.href != null
            ? <a className="photo-viewer__source" href={current.source.href}>{current.source.text}</a>
            : <span className="photo-viewer__source">{current.source.text}</span>
        )}
        {error && <div className="flash flash--error">{error}</div>}
        {menuItems != null && menuItems.length > 0 && (
          <MoreMenu label={i18n._('More actions for {name}', { name: current.originalName })} items={menuItems} onOpenChange={setMenuOpen} />
        )}
        <button type="button" className="icon-button" aria-label={i18n._('Close')} onClick={requestClose}>
          <Icon name="x" />
        </button>
      </div>
      <div
        ref={mainRef}
        className={zoomed ? 'photo-viewer__main photo-viewer__main--zoomed' : 'photo-viewer__main'}
        onClick={e => {
          // A click beside the photo closes; the click a swipe leaves behind must not.
          if (e.target === e.currentTarget && Date.now() - swipedAt.current > 500) requestClose()
        }}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <img
          className={zoomed ? 'photo-viewer__img photo-viewer__img--zoomed' : 'photo-viewer__img'}
          src={current.url}
          alt={current.alt ?? current.originalName}
          data-original-name={current.originalName}
          onDoubleClick={() => setZoomed(z => !z)}
        />
      </div>
      {images.length > 1 && (
        <div className="photo-viewer__nav">
          <button type="button" className="photo-viewer__nav-button" onClick={() => go(index - 1)} disabled={index === 0}><Trans>Previous</Trans></button>
          <button type="button" className="photo-viewer__nav-button" onClick={() => go(index + 1)} disabled={index === images.length - 1}><Trans id="Next">Next</Trans></button>
        </div>
      )}
    </div>
  )
}
