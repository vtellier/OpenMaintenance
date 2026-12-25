import { API, expect, failedRequest, test } from '../fixtures'

/**
 * Bug: a failed Dashboard "Done" showed a generic "Failed to save
 * intervention" instead of the backend's reason (the #51 fix reached
 * Equipment detail and History only). Done now opens the full form (#107);
 * a refused save still keeps it open with the reason. Since #325 slice 1
 * the Dashboard's overdue tasks are Do next cards, whose Log work opens the
 * Log work screen; the refusal shows under the job there.
 * Issue: #74, #107
 * Fixed in: open
 *
 * The form refuses a date after the browser's today (#307), so the browser's
 * clock is moved ahead: it takes a date that the server still refuses.
 */
test("a refused save from Dashboard Done keeps the form open and shows the backend's reason", async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/spaces/my-space/interventions/batch', 400))
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Done Error Boat', tracks_hours: false },
  })
  const eq = await eqRes.json()
  const taskName = 'Done Error Task'
  const taskRes = await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: taskName, months_interval: 1 },
  })
  const task = await taskRes.json()
  // An old intervention makes the task overdue, so the Dashboard lists it,
  // and old enough to hold one of Do next's three card slots (the run shares
  // one database and files run alphabetically).
  await page.request.post(`${API}/spaces/my-space/interventions`, {
    data: { task_id: task.id, date: '2015-06-01' },
  })

  await page.clock.setFixedTime('2100-01-01T12:00:00Z')
  await page.goto('/')
  await page.locator('.do-next__grid .card').filter({ hasText: taskName })
    .getByRole('link', { name: 'Log work' }).click()
  await page.waitForURL(`/s/my-space/log?task=${task.id}`)
  const job = page.locator('.log-work__job').filter({ hasText: taskName })
  await expect(job).toBeVisible()

  // The backend refuses a future date with {"error": "intervention date cannot be in the future"}.
  await page.getByLabel('Date', { exact: true }).fill('2099-12-31')
  await page.getByRole('button', { name: 'Save 1 job' }).click()

  await expect(job).toContainText('intervention date cannot be in the future')
  // The screen stays open, everything as typed.
  await expect(job).toBeVisible()
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2099-12-31')

  // Clean up for the later files: the run shares one database, and this task
  // would otherwise hold one of Do next's three card slots for them. Log the
  // job today — the server's real today, not the browser's moved clock — so
  // the task leaves Do next.
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const cleanup = await page.request.post(`${API}/spaces/my-space/interventions`, { data: { task_id: task.id, date: today } })
  expect(cleanup.ok(), await cleanup.text()).toBeTruthy()
})
