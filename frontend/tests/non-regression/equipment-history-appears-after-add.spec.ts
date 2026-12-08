import { API, expect, test } from '../fixtures'

/**
 * Bug: New intervention not shown in per-equipment History tab without page reload
 * Roadmap: Milestone 10 (same root cause as task list refresh)
 * Fixed in: open
 */
test('new intervention appears in equipment history tab without page reload', async ({ page }) => {
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'History Refresh Equipment', tracks_hours: false },
  })
  const eq = await eqRes.json()

  await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: 'History Refresh Task', months_interval: 6 },
  })

  await page.goto(`/s/my-space/equipments/${eq.id}/history`)
  await page.waitForURL(`/s/my-space/equipments/${eq.id}/history`)

  await expect(page.getByText('No history yet for this equipment.')).toBeVisible()

  await page.getByRole('button', { name: '+ Log intervention' }).click()
  await page.getByLabel('Task', { exact: true }).selectOption({ label: 'History Refresh Task' })
  await page.getByLabel('Date', { exact: true }).fill('2026-01-15')
  await page.getByRole('button', { name: 'Save' }).click()

  await expect(page.getByText('No history yet for this equipment.')).not.toBeVisible()
  await expect(page.getByText('History Refresh Task')).toBeVisible()
})
