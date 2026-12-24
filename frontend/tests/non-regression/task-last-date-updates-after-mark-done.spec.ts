import { API, expect, test, type Page } from '../fixtures'

/**
 * Bug: the equipment page stayed stale after logging an intervention — the
 * new job needed a page reload to show. (Before #322 the row's "Last:" line
 * pinned this; the job list of Done before pins it now.)
 * Roadmap: Milestone 10 — "Task card not updated after mark done"
 * Fixed in: open
 */

/** A part of the equipment page, scoped by its heading. */
function part(page: Page, heading: string) {
  return page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: heading, level: 2 }) })
}

test('task last-date updates after mark done without page reload', async ({ page }) => {
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Mark-Done Last Date Equipment', tracks_hours: false },
  })
  const eq = await eqRes.json()

  await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: 'Mark-Done Last Date Task', months_interval: 6 },
  })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)

  const done = part(page, 'Done before')
  await expect(done).toContainText('Nothing logged yet.')

  // Log the work from Done before (a program row carries no button since
  // #322): the form asks for the task.
  await done.getByRole('button', { name: 'Log work' }).click()
  const form = page.locator('.modal')
  await form.getByLabel('Task', { exact: true }).selectOption({ label: 'Mark-Done Last Date Task' })
  await form.getByRole('button', { name: 'Save' }).click()

  // The page reloads itself: the job is listed and the empty text is gone.
  await expect(form).toBeHidden()
  await expect(done).not.toContainText('Nothing logged yet.')
  await expect(done.locator('.history-item').filter({ hasText: 'Mark-Done Last Date Task' })).toBeVisible()
})
