// A list the user puts in order (the report's tasks, an equipment's photos):
// by one place with Move up and Move down or the arrow keys, anywhere by
// dragging. The page's part of it is hooks/useReorder.ts.

/** The order of the list once the item moves by `delta` places; unchanged at the ends or for an unknown item. A new array. */
export function moveItem<T>(order: T[], item: T, delta: number): T[] {
  const from = order.indexOf(item)
  const to = from + delta
  if (from < 0 || to < 0 || to >= order.length) return [...order]
  const moved = [...order]
  moved.splice(from, 1)
  moved.splice(to, 0, item)
  return moved
}

/** The order once the item is inserted before `before`, or at the end when it is null (a drop). Unchanged for an unknown item. */
export function moveItemBefore<T>(order: T[], item: T, before: T | null): T[] {
  if (!order.includes(item) || (before !== null && !order.includes(before))) return [...order]
  const moved = order.filter(other => other !== item)
  const at = before === null ? moved.length : moved.indexOf(before)
  moved.splice(at, 0, item)
  return moved
}
