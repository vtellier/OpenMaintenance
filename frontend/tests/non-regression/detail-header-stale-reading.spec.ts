import { apiPost, expect, test } from '../fixtures'

/**
 * Bug: the equipment page's header did not emphasize an old hour-meter
 * reading. It gave the "updated" text the class of a very stale one, which no
 * style rule matched there (doc/gui/equipments.md, "Equipment page").
 * The emphasis takes the warning token, the color the spec gives an old hour
 * meter, however old; the late red is only for what is overdue
 * (doc/gui/design.md, "Colors" and principle 4).
 * Issues: #308, #319
 */
test('the header emphasizes a reading more than 30 days old', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Stale Header Pump', tracks_hours: true, hours: 80 })
  const updated = page.locator('.detail-header__hours').getByText(/updated/)

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(updated).toHaveCSS('font-weight', '400')

  // The server dates the reading: the browser's clock is moved ahead instead.
  await page.clock.setFixedTime(new Date(Date.now() + 40 * 24 * 60 * 60 * 1000))
  await page.reload()
  // The warning token of the look, light #9a4a08 (doc/gui/design.md, "Colors").
  await expect(updated).toHaveCSS('color', 'rgb(154, 74, 8)')
  await expect(updated).toHaveCSS('font-weight', '600')
})
