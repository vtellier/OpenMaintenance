import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { moveItem, moveItemBefore } from '@/lib/reorder'

/** The controls of a row that a move can leave focused. */
type MoveControl = 'handle' | 'up' | 'down'

const SCROLL_EDGE = 48
const SCROLL_STEP = 16

/** The key of the first listed row, other than the dragged one, whose vertical middle is below the pointer; null when none is. */
function dropBefore(list: HTMLElement | null, draggedKey: string, pointerY: number): string | null {
  if (!list) return null
  for (const row of list.querySelectorAll<HTMLElement>('[data-move-id]')) {
    const key = row.dataset.moveId ?? ''
    if (key === draggedKey) continue
    const box = row.getBoundingClientRect()
    if (pointerY < box.top + box.height / 2) return key
  }
  return null
}

/** What scrolls the list inside the page (the body of a form's dialog), null when the page itself does. */
function scrollerOf(list: HTMLElement | null): HTMLElement | null {
  for (let el = list?.parentElement; el && el !== document.body; el = el.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight) return el
  }
  return null
}

/** Scrolls while the pointer is near the top or the bottom of what scrolls the list. */
function autoScroll(list: HTMLElement | null, pointerY: number) {
  const scroller = scrollerOf(list)
  // In a dialog, the page behind stays where it is.
  if (!scroller && list?.closest('[role="dialog"]')) return
  const box = scroller?.getBoundingClientRect()
  const scrolled = scroller ?? window
  if (pointerY < (box?.top ?? 0) + SCROLL_EDGE) scrolled.scrollBy(0, -SCROLL_STEP)
  else if (pointerY > (box?.bottom ?? window.innerHeight) - SCROLL_EDGE) scrolled.scrollBy(0, SCROLL_STEP)
}

/**
 * The rows of a list the user puts in order (doc/gui/report.md, "Task
 * selection and order"): drag the handle with a pointer, Move up, Move down,
 * or the arrow keys on the handle; focus stays on the moved row's control.
 * `ids` are the listed rows', in their order; `reorder` applies a change to
 * the order held by the caller.
 */
export function useReorder<Id extends string | number>(ids: Id[], reorder: (change: (order: Id[]) => Id[]) => void) {
  /** The control that takes focus once a move has re-rendered the list. */
  const focusAfter = useRef<{ id: Id; control: MoveControl } | null>(null)
  /** The row being dragged and the row it would be dropped before (null: at the end). */
  const [drag, setDrag] = useState<{ id: Id; before: Id | null } | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  /** The pointer's last vertical position while dragging, which the scroll loop keeps reading. */
  const pointerY = useRef(0)
  const dragging = drag !== null
  const draggedId = drag?.id

  const idOfDrop = (id: Id, y: number) => {
    const key = dropBefore(listRef.current, String(id), y)
    return ids.find(other => String(other) === key) ?? null
  }
  const idOfDropRef = useRef(idOfDrop)
  useEffect(() => {
    idOfDropRef.current = idOfDrop
  })

  // While a drag lasts, the list scrolls on every frame the pointer is near an edge, held still or not.
  useEffect(() => {
    if (!dragging || draggedId === undefined) return
    const id = draggedId
    let frame = requestAnimationFrame(function step() {
      autoScroll(listRef.current, pointerY.current)
      const before = idOfDropRef.current(id, pointerY.current)
      setDrag(d => (d && d.before !== before ? { id: d.id, before } : d))
      frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [dragging, draggedId])

  useEffect(() => {
    const target = focusAfter.current
    if (!target) return
    focusAfter.current = null
    const row = listRef.current?.querySelector(`[data-move-id="${CSS.escape(String(target.id))}"]`)
    const control = row?.querySelector<HTMLButtonElement>(`[data-control="${target.control}"]`)
    const fallback = row?.querySelector<HTMLButtonElement>('[data-control="handle"]')
    ;(control && !control.disabled ? control : fallback)?.focus()
  })

  function move(id: Id, delta: number, control: MoveControl) {
    focusAfter.current = { id, control }
    reorder(order => moveItem(order, id, delta))
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, id: Id) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    move(id, e.key === 'ArrowUp' ? -1 : 1, 'handle')
  }

  function onPointerDown(e: PointerEvent<HTMLButtonElement>, id: Id) {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    pointerY.current = e.clientY
    setDrag({ id, before: idOfDrop(id, e.clientY) })
  }

  function onPointerMove(e: PointerEvent<HTMLButtonElement>) {
    if (!drag) return
    pointerY.current = e.clientY
    const before = idOfDrop(drag.id, e.clientY)
    if (before !== drag.before) setDrag({ id: drag.id, before })
  }

  function onPointerEnd(e: PointerEvent<HTMLButtonElement>, drop: boolean) {
    if (!drag) return
    if (drop) {
      focusAfter.current = { id: drag.id, control: 'handle' }
      reorder(order => moveItemBefore(order, drag.id, drag.before))
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    setDrag(null)
  }

  return {
    listRef,
    /** A row of the list, marked while dragged, or as the one the drop goes before: `name`, `name--dragged`, `name--drop-before`. */
    rowProps: (id: Id, name: string) => ({
      'data-move-id': id,
      className: name
        + (drag?.id === id ? ` ${name}--dragged` : '')
        + (drag && drag.id !== id && drag.before === id ? ` ${name}--drop-before` : ''),
    }),
    /** The drop goes at the end of the list: the caller marks it there. */
    dropsAtEnd: drag !== null && drag.before === null,
    handleProps: (id: Id) => ({
      'data-control': 'handle',
      onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => onKeyDown(e, id),
      onPointerDown: (e: PointerEvent<HTMLButtonElement>) => onPointerDown(e, id),
      onPointerMove,
      onPointerUp: (e: PointerEvent<HTMLButtonElement>) => onPointerEnd(e, true),
      onPointerCancel: (e: PointerEvent<HTMLButtonElement>) => onPointerEnd(e, false),
    }),
    /** Move up (`delta` -1) and Move down (1). */
    moveProps: (id: Id, delta: -1 | 1) => ({
      'data-control': delta < 0 ? 'up' : 'down',
      disabled: ids.indexOf(id) === (delta < 0 ? 0 : ids.length - 1),
      onClick: () => move(id, delta, delta < 0 ? 'up' : 'down'),
    }),
  }
}
