import { API, expect, test } from '../fixtures'

/**
 * Bug: commissioning date displayed one day earlier than saved
 * Cause: new Date("YYYY-MM-DD") parses as UTC midnight; displaying with local-time
 *        getDate() shifts the date back by one day in negative UTC offset timezones.
 * Fixed by: using getUTCDate/getUTCMonth/getUTCFullYear in formatDate()
 */
test('commissioning date displays without off-by-one in the About part', async ({ page }) => {
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Commissioning Date Test', tracks_hours: false, commissioned_at: '2003-05-01' },
  })
  const eq = await eqRes.json()

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  // The date shows in the About part (the detail header of before #322 is gone).
  const about = page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'About', level: 2 }) })
  await expect(about).toContainText('In service since')
  await expect(about).toContainText('May 1, 2003')
  await expect(about).not.toContainText('Apr 30, 2003')
})
