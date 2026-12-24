import { API, expect, test } from '../fixtures'

/**
 * Bug: New intervention not shown in the equipment page's Done before without
 * page reload
 * Roadmap: Milestone 10 (same root cause as task list refresh)
 * Fixed in: open
 */
test('new intervention appears in the equipment page\'s Done before without page reload', async ({ page }) => {
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'History Refresh Equipment', tracks_hours: false },
  })
  const eq = await eqRes.json()

  await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: 'History Refresh Task', months_interval: 6 },
  })

  await page.goto(`/s/my-space/equipments/${eq.id}/history`)
  await page.waitForURL(`/s/my-space/equipments/${eq.id}/history`)
  const done = page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Done before', level: 2 }) })
  await expect(done).toContainText('Nothing logged yet.')

  await done.getByRole('button', { name: 'Log work' }).click()
  const modal = page.locator('.modal')
  await modal.getByLabel('Task', { exact: true }).selectOption({ label: 'History Refresh Task' })
  await modal.getByLabel('Date', { exact: true }).fill('2026-01-15')
  await modal.getByRole('button', { name: 'Save' }).click()

  await expect(done).not.toContainText('Nothing logged yet.')
  await expect(done.locator('.history-item').filter({ hasText: 'History Refresh Task' })).toBeVisible()
})
