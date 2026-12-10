import { apiPost, expect, test } from '../fixtures'

/**
 * Flow, not a bug: the equipment report page on a narrow screen
 * (doc/gui/report.md, "Narrow screens"). The preview keeps its printed width
 * and scrolls inside its own container, the page itself never scrolls sideways.
 * Issue: #223
 *
 * Runs only in the `mobile` project (playwright.config.ts), at 375 px.
 */

test.use({ viewport: { width: 375, height: 812 } })

test('the report page does not scroll sideways at 375 px', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Report Phone Eq', icon: '🔧' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Report Phone Eq Late', months_interval: 12 })
  await page.goto(`/s/my-space/equipments/${eq.id}/report`)
  await expect(page.getByRole('article', { name: 'Report document' })).toBeVisible()

  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

  expect(sideways).toBeLessThanOrEqual(0)
  // The controls come first, the preview scrolls inside its own container.
  const controls = await page.locator('.report-controls').boundingBox()
  const preview = await page.locator('.report-preview').boundingBox()
  expect(controls!.y).toBeLessThan(preview!.y)
  expect(preview!.x + preview!.width).toBeLessThanOrEqual(375)
})

test('the shortcut and sort buttons are at least 32 px tall, like the handle and the move buttons', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Report Touch Eq', icon: '🔧' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Report Touch Eq Late', months_interval: 12 })
  await page.goto(`/s/my-space/equipments/${eq.id}/report`)
  const tasks = page.getByRole('group', { name: 'Tasks' })

  const shortcut = await tasks.getByRole('button', { name: 'All', exact: true }).boundingBox()
  const sort = await tasks.getByRole('button', { name: 'Urgency' }).boundingBox()

  expect(shortcut!.height).toBeGreaterThanOrEqual(32)
  expect(sort!.height).toBeGreaterThanOrEqual(32)
})
