import { API, expect, failedRequest, test } from '../fixtures'

/**
 * Bug: saving an intervention with a future date shows a generic error
 * "Failed to save intervention" instead of the backend's reason
 * "intervention date cannot be in the future".
 * Since #324 the logging is Log work's step 2, reached from the History
 * page's "+ Log work" link; the batch save's refusal shows the reason under
 * the refused job.
 * Fixed in: open
 *
 * The form refuses a date after the browser's today (#307), so the browser's
 * clock is moved ahead: it takes a date that the server still refuses.
 */
test('saving an intervention with a future date shows the specific backend error', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/spaces/my-space/interventions/batch', 400))
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Error Message Test Equipment', tracks_hours: false },
  })
  const eq = await eqRes.json()

  await page.clock.setFixedTime('2100-01-01T12:00:00Z')
  await page.goto('/s/my-space/history')
  await page.getByRole('link', { name: '+ Log work' }).click()
  await page.waitForURL('/s/my-space/log')

  // A one-off repair with a date the server refuses.
  await page.getByLabel('One-off repair', { exact: true }).fill('Future test')
  await page.getByLabel('On', { exact: true }).selectOption(String(eq.id))
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await page.getByLabel('Date', { exact: true }).fill('2099-12-31')
  await page.getByRole('button', { name: 'Save 1 job' }).click()

  // The backend returns 400 with {"error": "intervention date cannot be in
  // the future", "index": 0}. The UI must surface that reason, not a generic
  // fallback.
  const error = page.getByRole('alert')
  await expect(error).toBeVisible()
  await expect(error).not.toContainText('Failed to save')
  await expect(error).toContainText('future')
})
