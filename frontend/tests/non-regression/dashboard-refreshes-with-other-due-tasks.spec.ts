import { API, expect, Page, test } from '../fixtures'

/**
 * Bug: after Done was saved on the Dashboard, the task stayed listed as
 * overdue whenever another equipment still had a due task. The due list's
 * equipment blocks and task rows were static arrays inside a reactive slot,
 * so they kept their first render (Arrow.js skill, Gotcha 9).
 * Since #325 slice 1 the Dashboard's overdue tasks are Do next cards, whose
 * Log work opens the Log work screen; the refresh is pinned there, and the
 * due-soon block below keeps its own Log work form.
 * Issue: #109
 * Fixed in: open
 */

async function equipmentWithDueTask(page: Page, name: string, equipment: Record<string, unknown>, lastDone: string, monthsInterval = 1) {
  const eq = await (await page.request.post(`${API}/spaces/my-space/equipments`, { data: { name, ...equipment } })).json()
  const task = await (await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: `${name} Task`, months_interval: monthsInterval },
  })).json()
  await page.request.post(`${API}/spaces/my-space/interventions`, { data: { task_id: task.id, date: lastDone } })
  return { eq, task, taskName: `${name} Task` }
}

test('Done on the Dashboard removes the task while another equipment keeps its due task', async ({ page }) => {
  // Overdue, and old enough to hold one of Do next's three card slots (the
  // run shares one database and files run alphabetically). Done today on a
  // monthly task, it leaves Do next entirely.
  const done = await equipmentWithDueTask(page, 'Refresh First Boat', { tracks_hours: true, hours: 100 }, '2015-01-01')
  // Only due soon (done 27 days ago on a monthly task: 1 to 4 days left, #82),
  // so it stays in its equipment block below the cards.
  const recently = new Date(Date.now() - 27 * 24 * 3600 * 1000).toISOString().slice(0, 10)
  const other = await equipmentWithDueTask(page, 'Refresh Second Car', { tracks_hours: false }, recently)

  await page.goto('/')
  await page.locator('.do-next__grid .card').filter({ hasText: done.taskName })
    .getByRole('link', { name: 'Log work' }).click()
  await page.waitForURL(`/s/my-space/log?task=${done.task.id}`)
  await page.getByRole('button', { name: 'Save 1 job' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1 job logged')).toBeVisible()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await page.waitForURL(`/s/my-space/tasks/${done.task.id}`)

  await page.goto('/')
  // The saved task left Do next, and the page shows the fresh list.
  await expect(page.locator('.do-next')).not.toContainText(done.taskName)
  // The remaining block is the other equipment's, whole.
  const block = page.locator('.equipment-block', { hasText: other.eq.name })
  await expect(block.locator('.equipment-block__name')).toHaveAttribute('href', `/s/my-space/equipments/${other.eq.id}`)
  await expect(block.locator('.equipment-block__hours')).toHaveCount(0)
  const otherRow = block.locator('.task-row', { hasText: other.taskName })
  await expect(otherRow.locator('.due-indicator')).toHaveText(/^Due soon — in \d+ days?$/)
  await expect(otherRow.locator('.due-indicator')).toHaveClass(/due-indicator--due-soon/)

  await block.getByRole('button', { name: 'Log work' }).click()
  const modal = page.locator('.modal')
  await expect(modal.getByLabel('Task', { exact: true })).toHaveValue(String(other.task.id))
})
