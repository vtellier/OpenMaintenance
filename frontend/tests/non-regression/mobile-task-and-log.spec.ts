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

  // Full width: the note spans the page's content, like the top bar above it,
  // which no column rule narrows (doc/gui/tasks.md, "Task page").
  const noteBox = await note.boundingBox()
  const barBox = await page.locator('.topbar').boundingBox()
  expect(noteBox).not.toBeNull()
  expect(barBox).not.toBeNull()
  expect(Math.abs(noteBox!.x - barBox!.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(noteBox!.width - barBox!.width)).toBeLessThanOrEqual(1)
})
