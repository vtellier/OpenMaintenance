import { API, expect, failedRequest, test } from '../fixtures'

/**
 * Bug: a failed Dashboard "Done" showed a generic "Failed to save
 * intervention" instead of the backend's reason (the #51 fix reached
 * Equipment detail and History only). Done now opens the full form (#107);
 * a refused save still keeps it open with the reason.
 * Issue: #74, #107
 * Fixed in: open
 *
 * The form refuses a date after the browser's today (#307), so the browser's
 * clock is moved ahead: it takes a date that the server still refuses.
 */
test("a refused save from Dashboard Done keeps the form open and shows the backend's reason", async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/spaces/my-space/interventions', 400))
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Done Error Boat', tracks_hours: false },
  })
  const eq = await eqRes.json()
  const taskName = 'Done Error Task'
  const taskRes = await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: taskName, months_interval: 1 },
  })
  const task = await taskRes.json()
  // An old intervention makes the task overdue, so the Dashboard lists it.
  await page.request.post(`${API}/spaces/my-space/interventions`, {
    data: { task_id: task.id, date: '2025-01-01' },
  })

  await page.clock.setFixedTime('2100-01-01T12:00:00Z')
  await page.goto('/')
  await page.locator('.task-row', { hasText: taskName }).getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('.modal').getByRole('heading', { name: 'Log intervention' })).toBeVisible()

  // The backend refuses a future date with {"error": "intervention date cannot be in the future"}.
  await page.locator('.modal').getByLabel('Date', { exact: true }).fill('2099-12-31')
  await page.getByRole('button', { name: 'Save' }).click()

  await expect(page.locator('.modal').locator('.flash--error')).toHaveText('intervention date cannot be in the future')
  await expect(page.locator('.modal').getByRole('heading', { name: 'Log intervention' })).toBeVisible()
})
