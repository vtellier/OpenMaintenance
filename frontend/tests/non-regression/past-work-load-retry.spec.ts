import { apiPost, expect, failedRequest, test } from '../fixtures'

/**
 * Review of #324: the past-work page never cleared its loadError, so Try
 * again kept the error after a reload that succeeded, and a failed reload
 * hid the question on the reading behind the error screen for good
 * (TaskPage clears it on a successful reload). Issue: #324
 */

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)

/**
 * Fails one GET of one intervention, then lets the reads through. The route
 * reads the job first on every full page load (page.tsx looks it up to move
 * the address to the job's space), so a test that arms this before the load
 * skips that read (skip = 1); armed once the page is loaded, the next GET is
 * the page's own (skip = 0).
 */
async function failNextJobRead(page: import('../fixtures').Page, id: number, skip = 0) {
  let gets = 0
  let failed = false
  await page.route('**/api/interventions/*', route => {
    if (!failed && route.request().method() === 'GET' && ++gets > skip) {
      failed = true
      return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' })
    }
    return route.continue()
  })
  return `/api/interventions/${id}`
}

test('Try again after a failed load clears the error and shows the job', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Retry Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Retry Service', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24' })

  // The route's own lookup reads the job first on the load: skip it, and fail
  // the page's read.
  const path = await failNextJobRead(page, inv.id, 1)
  expectErrors(failedRequest(path, 500))

  await page.goto(`/s/my-space/history/${inv.id}`)
  await expect(page.getByRole('alert')).toContainText('Could not load the job. Try again.')

  // The retry succeeds: the error clears and the job shows.
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Past Work Retry Service')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a failed reload after an edit hides the reading question until Try again succeeds', async ({ page, expectErrors }) => {
  // An equipment at 500 h, set by its latest intervention; an older one recorded 300 h.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Retry Doubt Engine', tracks_hours: true, hours: 100 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Retry Doubt Service', hours_interval: 100 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: daysAgo(10), hours_at: 300 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: daysAgo(1), hours_at: 500 })

  await page.goto(`/s/my-space/history/${inv.id}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const form = page.locator('.dialog--sheet')

  // The reload after the save fails; the save itself goes through.
  const path = await failNextJobRead(page, inv.id)
  expectErrors(failedRequest(path, 500))
  await form.getByLabel('Hour meter', { exact: true }).fill('450')
  await form.getByRole('button', { name: 'Save' }).click()

  // The error screen replaces the page, and the question on the reading is hidden with it.
  await expect(page.getByRole('alert')).toContainText('Could not load the job. Try again.')
  await expect(page.getByRole('heading', { name: 'Keep the hour meter reading?' })).toHaveCount(0)

  // Try again succeeds: the error clears and the question comes back.
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Keep the hour meter reading?' })).toBeVisible()
})
