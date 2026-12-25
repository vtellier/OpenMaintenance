import { API, expect, test } from '../fixtures'

/**
 * Bug: New intervention not shown in the equipment page's Done before without
 * page reload. Since #323 logging happens on the Log work screen, and Done
 * returns to the equipment page, which shows the job.
 * Roadmap: Milestone 10 (same root cause as task list refresh)
 * Fixed in: open
 */
test('the equipment page\'s Done before shows the job logged from its Log work link', async ({ page }) => {
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'History Refresh Equipment', tracks_hours: false },
  })
  const eq = await eqRes.json()

  await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: 'History Refresh Task', months_interval: 6 },
  })

  await page.goto(`/s/my-space/equipments/${eq.id}/history`)
  const done = page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Done before', level: 2 }) })
  await expect(done).toContainText('Nothing logged yet.')

  // Log work from Done before opens the Log work screen on this equipment's tasks.
  await done.getByRole('link', { name: 'Log work' }).click()
  await page.waitForURL(`/s/my-space/log?equipment=${eq.id}`)
  await page.locator('.log-work__task').filter({ hasText: 'History Refresh Task' }).getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  // A fixed date, before today: its text is known.
  await page.getByLabel('Date', { exact: true }).fill('2026-01-15')
  await page.getByRole('button', { name: 'Save 1 job' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1 job logged')).toBeVisible()
  // Done returns to the equipment page, the page Log work was opened from.
  await dialog.getByRole('button', { name: 'Done' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)

  await expect(done).not.toContainText('Nothing logged yet.')
  await expect(done.locator('.history-item').filter({ hasText: 'History Refresh Task' })).toBeVisible()
})
