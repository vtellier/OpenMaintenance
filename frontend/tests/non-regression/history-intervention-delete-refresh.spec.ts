import { API, expect, test } from '../fixtures'

/**
 * Bug: History intervention list does not refresh dynamically after deleting an intervention
 * Roadmap: Milestone 1 — "Fix dynamic refresh issues"
 * Since #324 slice 3 the delete lives on the past-work page a History row
 * opens; coming Back, the list no longer shows the deleted job.
 * Fixed in: open
 */
test('History intervention list refreshes dynamically after deleting an intervention', async ({ page }) => {
  // Arrange — create an equipment, a task, and an intervention via API
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Delete Test Equipment', tracks_hours: false },
  })
  const eq = await eqRes.json()

  const taskRes = await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: 'Delete Test Task', months_interval: 6 },
  })
  const task = await taskRes.json()

  await page.request.post(`${API}/spaces/my-space/interventions`, {
    data: { task_id: task.id, date: '2026-01-15' },
  })

  // Navigate to the history page, scoped to its equipment: the run shares one
  // database, and the page shows the first 50 rows of the whole list.
  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  await page.waitForURL(`/s/my-space/history?equipment=${eq.id}`)

  // The intervention should be visible
  const itemRow = page.locator('.history-item').filter({ hasText: 'Delete Test Task' })
  await expect(itemRow).toBeVisible()

  // Act — open the job's page and delete it there
  await itemRow.click()
  await page.getByRole('button', { name: 'More actions for Delete Test Task' }).click()
  await page.getByRole('menuitem', { name: 'Delete this job' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()

  // Assert — Back on History, the intervention is no longer in the list
  await page.waitForURL(`/s/my-space/history?equipment=${eq.id}`)
  await expect(page.locator('.history-item').filter({ hasText: 'Delete Test Task' })).toHaveCount(0)
})
