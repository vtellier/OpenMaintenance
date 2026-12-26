import { API, apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Bug: at 360 px the three Can't do yet tiles on Home broke "professional"
 * mid-word — the tile's 13 px of side padding left too little room for the
 * label, and body's overflow-wrap: anywhere then splits the word
 * (doc/gui/design.md, "Layout": from 360 px wide nothing scrolls sideways;
 * the approved prototype keeps the words whole).
 * Issue: #357, review.
 *
 * Runs only in the `mobile` project (playwright.config.ts).
 */

/** The local today plus offset days, as the app's today parameter reads it. */
function day(offset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const date = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${date}`
}

/** Sets a task aside through the API, as the form would. */
async function setAsideViaApi(page: Page, taskId: number, input: Record<string, unknown>) {
  const res = await page.request.put(`${API}/tasks/${taskId}/set-aside?today=${day(0)}`, { data: input })
  expect(res.ok(), `PUT set-aside: ${await res.text()}`).toBeTruthy()
}

test('at 360 px a Can\'t do yet tile keeps the word "professional" on one line', async ({ page }) => {
  // At 360 px, the narrowest the app supports (doc/gui/design.md, "Layout").
  await page.setViewportSize({ width: 360, height: 740 })
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Tile Label Boat' })
  for (const [name, reason] of [
    ['Tile Label Oil', 'professional'],
    ['Tile Label Filter', 'part'],
    ['Tile Label Haul', 'moment'],
  ] as const) {
    const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name, months_interval: 12 })
    await setAsideViaApi(page, task.id, { reason })
  }

  await page.goto('/s/my-space')
  const tile = page.locator('.tile').filter({ hasText: 'professional' })
  await expect(tile).toBeVisible()

  // The word itself must sit on one line: a mid-word break splits its range
  // into one rect per line, while a wrap at a space before it leaves the word
  // whole on its own line.
  const diagnostics = await tile.evaluate(async el => {
    await document.fonts.ready
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let node: Text | null = null
    while (walker.nextNode()) {
      const n = walker.currentNode as Text
      if (n.data.includes('professional')) {
        node = n
        break
      }
    }
    if (node === null) throw new Error('no text node holds "professional"')
    const start = node.data.indexOf('professional')
    const range = document.createRange()
    range.setStart(node, start)
    range.setEnd(node, start + 'professional'.length)
    const tops = [...range.getClientRects()].map(r => Math.round(r.top))
    // The word's width and the room the tile gives it, for the failure message.
    const cs = getComputedStyle(el)
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
    const wordWidth = Math.round(ctx.measureText('professional').width * 10) / 10
    const room = Math.round((el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) * 10) / 10
    return { tops, wordWidth, room }
  })
  expect(diagnostics.tops.length, `the word "professional" sits on one line, not broken mid-word (line tops: ${diagnostics.tops.join(', ')}; word ${diagnostics.wordWidth} px in ${diagnostics.room} px of room)`).toBe(1)
})
