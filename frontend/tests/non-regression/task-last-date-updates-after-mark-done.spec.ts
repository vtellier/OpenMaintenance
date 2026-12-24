import { API, expect, test } from '../fixtures'

/**
 * Bug: "Last: never" stays stale after logging an intervention — requires page reload
 * Roadmap: Milestone 10 — "Task card not updated after mark done"
 * Fixed in: open
 */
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

  await expect(page.getByText('Last: never')).toBeVisible()

  await page.locator('.task-row').getByRole('button', { name: 'Log work' }).click()
  await page.getByRole('button', { name: 'Save' }).click()

  await expect(page.getByText('Last: never')).not.toBeVisible()
})
