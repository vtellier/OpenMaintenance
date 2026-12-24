import { API, expect, test } from '../fixtures'

/**
 * Bug: commissioning date displayed one day earlier than saved
 * Cause: new Date("YYYY-MM-DD") parses as UTC midnight; displaying with local-time
 *        getDate() shifts the date back by one day in negative UTC offset timezones.
 * Fixed by: using getUTCDate/getUTCMonth/getUTCFullYear in formatDate()
 */
test('commissioning date displays without off-by-one in equipment header', async ({ page }) => {
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Commissioning Date Test', tracks_hours: false, commissioned_at: '2003-05-01' },
  })
  const eq = await eqRes.json()

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByText('In service since 1 May 2003').waitFor()

  await expect(page.getByText('In service since 1 May 2003')).toBeVisible()
  await expect(page.getByText('In service since 30 Apr 2003')).not.toBeVisible()
})
