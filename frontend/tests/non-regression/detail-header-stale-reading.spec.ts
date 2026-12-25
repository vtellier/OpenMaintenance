import { apiPost, expect, test } from '../fixtures'

/**
 * Bug: the equipment page did not emphasize an old hour-meter reading. The
 * emphasis takes the warning token, the color the spec gives an old hour
 * meter, however old; the late red is only for what is overdue
 * (doc/gui/equipments.md, "Equipment page"; doc/gui/design.md, "Colors" and
 * principle 4). Since #322 the reading lives in the page's hour-meter block,
 * which gives its "read …" text the warning token once the reading is more
 * than 7 days old, on an equipment in service. The old header's bold
 * emphasis went away with the header: the spec specifies the color only.
 * Issues: #308, #319, #322
 */
test('the hour-meter block colors a reading more than 7 days old with the warning token', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Stale Header Pump', tracks_hours: true, hours: 80 })
  const hourMeter = page.locator('.hour-meter')

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  // A fresh reading is plain: the block shows its "read …" text, and no
  // warning-colored text in it.
  await expect(hourMeter).toContainText('80 h')
  await expect(hourMeter).toContainText(/read /)
  await expect(hourMeter.locator('.text-warning')).toHaveCount(0)

  // The server dates the reading: the browser's clock is moved ahead instead.
  await page.clock.setFixedTime(new Date(Date.now() + 10 * 24 * 60 * 60 * 1000))
  await page.reload()
  // The warning token of the look, light #9a4a08 (doc/gui/design.md, "Colors").
  const stale = hourMeter.locator('.text-warning')
  await expect(stale).toContainText('read 10 days ago')
  await expect(stale).toHaveCSS('color', 'rgb(154, 74, 8)')
})
