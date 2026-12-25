import { apiPost, expect, failedRequest, test } from '../fixtures'

/**
 * Review of #325: a failed load on Home showed only "Failed to load data",
 * with no Try again (doc/gui/design.md, "Layout": a load that fails says so
 * in place, with Try again), and a later success never cleared the error.
 * Issue: #325
 */
test('a failed load on Home says so with Try again, and a retry that succeeds clears the error', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Home Retry Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Home Retry Oil', months_interval: 1 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-10-01' })

  // The page's own read of the tasks fails once; the retry reads them again.
  let failed = false
  await page.route('**/api/spaces/my-space/tasks*', route => {
    if (!failed && route.request().method() === 'GET') {
      failed = true
      return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' })
    }
    return route.continue()
  })
  expectErrors(failedRequest('/api/spaces/my-space/tasks', 500))

  await page.goto('/s/my-space/')
  await expect(page.getByRole('alert')).toContainText('Failed to load data')
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()

  // The retry succeeds: the error clears and Home shows.
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Do next', exact: true })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
