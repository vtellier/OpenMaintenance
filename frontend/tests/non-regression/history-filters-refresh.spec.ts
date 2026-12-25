import { API, expect, test } from '../fixtures'

/**
 * Bug: History filters do not trigger a refresh of the view
 * Roadmap: Milestone 1 — "Fix dynamic refresh issues"
 * Fixed in: open
 */
test('History filters trigger a refresh of the view', async ({ page }) => {
  // Arrange — create two equipments with one intervention each.
  // Unique names: the run shares one database.
  const eq1Res = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'History Filter Boat A', tracks_hours: false },
  })
  const eq1 = await eq1Res.json()

  const eq2Res = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'History Filter Boat B', tracks_hours: false },
  })
  const eq2 = await eq2Res.json()

  const task1Res = await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq1.id, name: 'History Filter Oil change', months_interval: 6 },
  })
  const task1 = await task1Res.json()

  const task2Res = await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq2.id, name: 'History Filter Filter change', months_interval: 12 },
  })
  const task2 = await task2Res.json()

  // Log one intervention per equipment
  await page.request.post(`${API}/spaces/my-space/interventions`, {
    data: { task_id: task1.id, date: '2026-01-15' },
  })
  await page.request.post(`${API}/spaces/my-space/interventions`, {
    data: { task_id: task2.id, date: '2026-03-10' },
  })

  // Navigate to the history page
  await page.goto('/s/my-space/history')
  await page.waitForURL('/s/my-space/history')

  // Both interventions should be visible initially, scoped to this spec's rows.
  const rowA = page.locator('.history-item').filter({ hasText: 'History Filter Boat A' })
  const rowB = page.locator('.history-item').filter({ hasText: 'History Filter Boat B' })
  await expect(rowA).toBeVisible()
  await expect(rowB).toBeVisible()

  // Act — apply a filter selecting only "History Filter Boat A"
  await page.getByRole('combobox').selectOption(String(eq1.id))

  // Assert — only "History Filter Boat A" intervention should remain visible
  await expect(rowA).toBeVisible()
  await expect(rowB).not.toBeVisible()
})