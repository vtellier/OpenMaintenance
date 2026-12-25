import { API, expect, failedRequest, test } from '../fixtures'

/**
 * Bug: the equipment create modal and the "Update hours" page showed a
 * generic "Failed to add equipment" / "Failed to update hours" instead of
 * the backend's reason, so a refused reading (e.g. a negative one) gave the
 * user no clue what to fix.
 * Issue: #102
 * Fixed in: open
 */
test('creating an equipment with negative hours shows the reason', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/spaces/my-space/equipments', 400))
  await page.goto('/s/my-space/equipments')
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  const modal = page.getByRole('dialog', { name: 'Add equipment' })
  await modal.getByPlaceholder('e.g. Main Engine').fill('Negative Hours Engine')
  await modal.getByRole('checkbox', { name: 'It has an hour meter' }).check()
  await modal.getByLabel('Reading now').fill('-5')
  await modal.getByRole('button', { name: 'Save' }).click()

  await expect(modal.locator('.flash--error')).toHaveText('Hours cannot be negative')
})

test("a refused Update hours shows the backend's reason", async ({ page, expectErrors }) => {
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Update Hours Reason Engine', tracks_hours: true, hours: 100 },
  })
  const eq = await eqRes.json()
  expectErrors(failedRequest(`/api/equipments/${eq.id}/hours`, 400))

  await page.goto(`/s/my-space/equipments/${eq.id}/edit/hours`)
  await expect(page.getByRole('heading', { name: 'Update hours' })).toBeVisible()
  await page.getByLabel('Reading now').fill('150')

  // The reading moves on elsewhere while the page is open: 150 is now lower
  // than the current reading, and the server refuses it.
  await page.request.put(`${API}/equipments/${eq.id}/hours`, { data: { hours: 200 } })
  await page.getByRole('button', { name: 'Update hours' }).click()

  await expect(page.locator('.flash--error')).toHaveText(
    'hours cannot be lower than the current reading (200 h)',
  )
})
