import { API, expect, failedRequest, test } from '../fixtures'

/**
 * Bug: saving an intervention with a future date shows a generic error
 * "Failed to save intervention" instead of the backend's reason
 * "intervention date cannot be in the future".
 * Fixed in: open
 *
 * The form refuses a date after the browser's today (#307), so the browser's
 * clock is moved ahead: it takes a date that the server still refuses.
 */
test('saving an intervention with a future date shows the specific backend error', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/spaces/my-space/interventions', 400))
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Error Message Test Equipment', tracks_hours: false },
  })
  const eq = await eqRes.json()

  await page.clock.setFixedTime('2100-01-01T12:00:00Z')
  await page.goto('/s/my-space/history')
  await page.getByRole('button', { name: '+ Log intervention' }).click()

  // Fill the form: equipment + exceptional label + a future date.
  const modal = page.locator('.modal')
  await modal.getByLabel('Equipment', { exact: true }).selectOption(String(eq.id))
  await page.getByLabel('Exceptional intervention').check()
  await page.getByPlaceholder('e.g. Replaced broken impeller').fill('Future test')
  await page.locator('.modal').getByLabel('Date', { exact: true }).fill('2099-12-31')

  await page.getByRole('button', { name: 'Save' }).click()

  // The backend returns 400 with {"error": "intervention date cannot be in the future"}.
  // The UI must surface that reason, not a generic fallback.
  const errorFlash = page.locator('.flash--error')
  await expect(errorFlash).toBeVisible()
  await expect(errorFlash).not.toContainText('Failed to save intervention')
  await expect(errorFlash).toContainText('future')
})
