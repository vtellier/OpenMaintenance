import { apiPost, expect, test } from '../fixtures'

/**
 * Bug: the icon picker logged a page error the second time it opened, on the
 * binary. The first opening loads the emoji data with a GET and keeps it in
 * IndexedDB; the next one checks it with a HEAD on the same URL, and the
 * binary answered 405 to every HEAD. The Vite dev server answers HEAD, so only
 * `pnpm test:prod` can see this one fail.
 * Issue: https://github.com/vtellier/OpenMaintenance/issues/189
 */
test('the icon picker opens a second time without an error', async ({ page }) => {
  const eq = await apiPost(page, '/equipments', { name: 'Icon Picker Twice Dinghy', icon: '⛵' })
  await page.goto(`/equipments/${eq.id}`)

  const emojiData = /\/data[^/]*\.json$/
  const firstLoad = page.waitForResponse(r => r.request().method() === 'GET' && emojiData.test(new URL(r.url()).pathname))
  await page.getByTitle('Change icon').click()
  expect((await firstLoad).status()).toBe(200)
  await page.locator('.icon-picker__backdrop').click({ position: { x: 5, y: 5 } })
  await expect(page.locator('.icon-picker__popover')).toBeHidden()

  const check = page.waitForResponse(r => r.request().method() === 'HEAD' && emojiData.test(new URL(r.url()).pathname))
  await page.getByTitle('Change icon').click()
  expect((await check).status()).toBe(200)
  await expect(page.getByRole('button', { name: 'Reset to 🔧' })).toBeVisible()
})
