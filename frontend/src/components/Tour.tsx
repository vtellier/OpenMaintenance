import { i18n } from '@lingui/core'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDialogFocus } from '@/hooks/useDialogFocus'
import { TOUR_STEPS, nextButtonLabel, tourPositionText, visibleTourSteps } from '@/lib/tour'
import type { TourStep } from '@/lib/tour'

interface TourProps {
  /** Called when the tour closes, however it ends: the page marks it as seen. */
  onClose: () => void
}

interface ResolvedStep {
  step: TourStep
  /** The part on the screen the step points at. */
  el: HTMLElement
}

/** The gap between the lit part and the edge of the hole that lights it. */
const HOLE_GAP = 6

/** Whether the element is on the screen: a bar hidden by the width's breakpoint has no box. */
function isVisible(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0
}

/** The first element carrying the `data-tour` key that is on the screen, or null. */
function firstVisible(key: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${key}"]`)) {
    if (isVisible(el)) return el
  }
  return null
}

/**
 * The steps the tour shows on this screen, each with the part it points at: a
 * step whose part is not on the screen points at its section instead; without
 * that either, the step is left out (doc/gui/dashboard.md, "Tour").
 */
function resolveSteps(): ResolvedStep[] {
  const available = new Set<string>()
  for (const step of TOUR_STEPS) {
    for (const key of step.targets) {
      if (firstVisible(key) !== null) available.add(key)
    }
  }
  return visibleTourSteps(available).map(step => ({
    step,
    el: step.targets.map(firstVisible).find((el): el is HTMLElement => el !== null)!,
  }))
}

/**
 * Scrolls the part into view, under the top bar. A part of the bottom tabs is
 * fixed and always in view, so the page does not move for it.
 */
function scrollIntoView(el: HTMLElement): void {
  if (el.closest('.navbar-mobile') !== null) return
  const top = el.getBoundingClientRect().top + window.scrollY - 90
  window.scrollTo(0, Math.max(0, top))
}

/**
 * The tour of Home (doc/gui/dashboard.md, "Tour"): six steps over the real
 * screen. The part a step points at stays lit inside a hole, the rest is
 * darkened by the hole's shadow, and the card next to the hole explains the
 * step. Next, Back and Skip; Escape skips. The overlay covers the screen, so
 * the page behind is inert and no other dialog opens over the tour. The step
 * list is resolved when the tour opens and again on a resize, the bars
 * swapping at the width's breakpoint.
 */
export function Tour({ onClose }: TourProps) {
  const [steps, setSteps] = useState<ResolvedStep[]>(resolveSteps)
  const [index, setIndex] = useState(0)
  const overlayRef = useRef<HTMLDivElement>(null)
  const holeRef = useRef<HTMLDivElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const primaryRef = useRef<HTMLButtonElement>(null)
  // Tab goes round the card's controls, and closing gives the focus back.
  useDialogFocus(overlayRef)

  const current = steps[index] ?? null
  // The step itself, not its resolved wrapper: a resize resolves the steps
  // again into new wrappers around the same step objects, and the effect
  // below is keyed on this, so a resize does not scroll back or take the
  // focus again.
  const step = current?.step ?? null

  /** Positions the hole over the current part and the card next to it. */
  const place = useCallback(() => {
    const hole = holeRef.current
    const tip = tipRef.current
    const resolved = steps[index]
    if (hole === null || tip === null || resolved === undefined || !resolved.el.isConnected) return
    const rect = resolved.el.getBoundingClientRect()
    hole.style.left = `${rect.left - HOLE_GAP}px`
    hole.style.top = `${rect.top - HOLE_GAP}px`
    hole.style.width = `${rect.width + 2 * HOLE_GAP}px`
    hole.style.height = `${rect.height + 2 * HOLE_GAP}px`
    // The card sits below the part when it fits, above it otherwise; when
    // neither fits (a short window), beside the part — right, then left —
    // and as a last resort at the bottom of the screen. It never covers the
    // lit part when a placement clears it, and never goes off the screen.
    const tipWidth = tip.offsetWidth
    const tipHeight = tip.offsetHeight
    const below = rect.bottom + 18 + tipHeight < window.innerHeight
    const above = rect.top - 18 - tipHeight > 0
    const holeRight = rect.right + HOLE_GAP
    const holeLeft = rect.left - HOLE_GAP
    const besideRight = holeRight + 18 + tipWidth <= window.innerWidth - 16
    const besideLeft = holeLeft - 18 - tipWidth >= 16
    const clampX = () => Math.min(Math.max(16, rect.left), window.innerWidth - tipWidth - 16)
    let x: number
    let y: number
    if (below || above) {
      y = below ? rect.bottom + 18 : rect.top - 18 - tipHeight
      x = clampX()
    } else if (besideRight || besideLeft) {
      x = besideRight ? holeRight + 18 : holeLeft - 18 - tipWidth
      y = Math.min(Math.max(16, rect.top), Math.max(16, window.innerHeight - tipHeight - 16))
    } else {
      y = window.innerHeight - tipHeight - 16
      x = clampX()
    }
    tip.style.top = `${y}px`
    tip.style.left = `${x}px`
  }, [steps, index])

  // A new step: its part scrolls into view, the hole and the card are placed,
  // and the primary button takes the focus. Keyed on the step alone, not on
  // the resolved list or on `place`: a resize re-resolves the steps around
  // the same step objects and only re-places (the effect below).
  useLayoutEffect(() => {
    if (current === null) return
    scrollIntoView(current.el)
    place()
    primaryRef.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deliberately keyed on the step alone; see the comment above.
  }, [step])

  // A resize (or any re-resolve of the steps) moves the parts: place the hole
  // and the card again, without scrolling or moving the focus.
  useEffect(() => {
    place()
  }, [place])

  // A scroll moves the parts: the hole follows. A resize can swap the bars
  // and move a part off the screen: the steps are resolved again.
  useEffect(() => {
    function onScroll() {
      place()
    }
    function onResize() {
      const next = resolveSteps()
      if (next.length === 0) {
        onClose()
        return
      }
      setSteps(next)
      setIndex(i => Math.min(i, next.length - 1))
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
    }
  }, [place, onClose])

  // Escape skips (doc/gui/dashboard.md, "Tour").
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  // Fonts arriving late move the parts: place again once they are in.
  useEffect(() => {
    let live = true
    document.fonts?.ready.then(() => {
      if (live) place()
    }).catch(() => {})
    return () => {
      live = false
    }
  }, [place])

  // Nothing to point at: the tour does not open.
  useEffect(() => {
    if (steps.length === 0) onClose()
  }, [steps, onClose])

  if (current === null) return null

  const last = index === steps.length - 1

  function next() {
    if (last) onClose()
    else setIndex(i => i + 1)
  }

  return (
    <div ref={overlayRef} className="tour-overlay">
      <div ref={holeRef} className="tour__hole" aria-hidden="true" />
      <div ref={tipRef} className="tour__tip" role="dialog" aria-modal="true" aria-labelledby="tour__title">
        <p className="tour__position">{tourPositionText(index, steps.length)}</p>
        <h2 className="tour__title" id="tour__title">{current.step.title()}</h2>
        <p className="tour__text">{current.step.text()}</p>
        <div className="tour__actions">
          <button ref={primaryRef} type="button" className="button button--main" onClick={next}>
            {nextButtonLabel(last)}
          </button>
          {index > 0 && (
            <button type="button" className="button button--secondary" onClick={() => setIndex(i => i - 1)}>
              {i18n._('Back')}
            </button>
          )}
          {!last && (
            <button type="button" className="button button--text" onClick={onClose}>
              {i18n._('Skip')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
