import { API, apiPost, expect, test } from '../fixtures'

/**
 * Flow, not a bug: the task page and Log work's step 1 on a phone, against
 * the approved prototype (doc/gui/tasks.md, "Task page"; doc/gui/interventions.md,
 * "Step 1: choose the jobs") — the task page's columns are the full width of
 * the page, and a task's timing text sits on the right of its row.
 * Issue: #357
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

test('a set-aside task page is the full width of a phone, even with short texts', async ({ page }) => {
  // Short texts throughout, and a complete task (commissioned today), so no
  // text is wide enough to stretch the column on its own: the page must be
  // full width because the columns are, not because a text forces it.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Mt Boat', commissioned_at: day(0) })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Mt Task', months_interval: 12 })
  const res = await page.request.put(`${API}/tasks/${task.id}/set-aside?today=${day(0)}`, { data: { reason: 'part', note: 'Rigger' } })
  expect(res.ok(), `PUT set-aside: ${await res.text()}`).toBeTruthy()

  await page.goto(`/s/my-space/tasks/${task.id}`)
  const note = page.locator('.set-aside-note')
  await expect(note).toBeVisible()

  // Full width: the note spans the page's content width — the content box of
  // main.app-content, which no column rule narrows (doc/gui/tasks.md, "Task
  // page"). The top bar is not the reference: since #357 it sits 10 px outside
  // the page margin on each side (doc/gui/navigation.md, "Pages below a
  // section"), so it is wider than the page's content by design.
  const noteBox = await note.boundingBox()
  const content = await page.locator('main.app-content').evaluate((el) => {
    const style = getComputedStyle(el)
    const box = el.getBoundingClientRect()
    const left = parseFloat(style.paddingLeft)
    const right = parseFloat(style.paddingRight)
    return { x: box.x + left, width: box.width - left - right }
  })
  expect(noteBox).not.toBeNull()
  expect(Math.abs(noteBox!.x - content.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(noteBox!.width - content.width)).toBeLessThanOrEqual(1)
})

test("on a phone, a task's timing text sits on the right of its row in Log work's step 1", async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Mt Log Engine', commissioned_at: '2020-01-01' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Mt Log Oil', months_interval: 1 })
  await page.goto('/s/my-space/log')

  const row = page.locator('.log-work__task').filter({ hasText: 'Mt Log Oil' })
  await expect(row).toBeVisible()
  const timing = row.locator('.list-row__value')
  await expect(timing).toBeVisible()
  await expect(timing).toContainText(/late/)

  // On the right of the row, not on a third line under the equipment: its
  // right edge is the row's, and the text block does not hold it
  // (doc/gui/interventions.md, "Step 1: choose the jobs").
  const rowBox = await row.boundingBox()
  const timingBox = await timing.boundingBox()
  expect(rowBox).not.toBeNull()
  expect(timingBox).not.toBeNull()
  expect(Math.abs(timingBox!.x + timingBox!.width - (rowBox!.x + rowBox!.width))).toBeLessThanOrEqual(1)
  await expect(row.locator('.list-row__text')).not.toContainText(/late/)
})
