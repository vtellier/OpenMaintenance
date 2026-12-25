import { API, expect, test, type Page } from '../fixtures'

/**
 * Bug: the equipment page stayed stale after logging an intervention — the
 * new job needed a page reload to show. (Before #322 the row's "Last:" line
 * pinned this; the job list of Done before pins it now.) Since #323 logging
 * happens on the Log work screen, and Done returns to the equipment page,
 * which shows the job.
 * Roadmap: Milestone 10 — "Task card not updated after mark done"
 * Fixed in: open
 */

/** A part of the equipment page, scoped by its heading. */
function part(page: Page, heading: string) {
  return page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: heading, level: 2 }) })
}

test('the equipment page shows the job logged from its Log work link when Done returns to it', async ({ page }) => {
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Mark-Done Last Date Equipment', tracks_hours: false },
  })
  const eq = await eqRes.json()

  await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: 'Mark-Done Last Date Task', months_interval: 6 },
  })

  await page.goto(`/s/my-space/equipments/${eq.id}`)

  const done = part(page, 'Done before')
  await expect(done).toContainText('Nothing logged yet.')

  // Log work from Done before opens the Log work screen on this equipment's
  // tasks: step 1 shows this equipment's tasks only, the filter left empty —
  // an equipment way in selects by id, never presets a name filter.
  await done.getByRole('link', { name: 'Log work' }).click()
  await page.waitForURL(`/s/my-space/log?equipment=${eq.id}`)
  await expect(page.getByLabel('Filter tasks')).toHaveValue('')
  const task = page.locator('.log-work__task').filter({ hasText: 'Mark-Done Last Date Task' })
  await expect(task).toBeVisible()
  await task.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await page.getByRole('button', { name: 'Save 1 job' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1 job logged')).toBeVisible()
  // Done returns to the equipment page, the page Log work was opened from.
  await dialog.getByRole('button', { name: 'Done' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)

  // The page shows the job: the empty text is gone and the job is listed.
  await expect(done).not.toContainText('Nothing logged yet.')
  await expect(done.locator('.history-item').filter({ hasText: 'Mark-Done Last Date Task' })).toBeVisible()
})
