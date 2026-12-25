import { apiPost, expect, test } from '../fixtures'

/**
 * Bug: the icon picker logged a page error the second time it opened, on the
 * binary. The first opening loads the emoji data with a GET and keeps it in
 * IndexedDB; the next one checks it with a HEAD on the same URL, and the
 * binary answered 405 to every HEAD. The Vite dev server answers HEAD, so only
 * `pnpm test:prod` can see this one fail. `backend/tests/spa_head_test.go`
 * pins the 405; this spec guards the UI side, which can regress on its own:
 * the frontend picks the data URL and the picker library picks the HEAD check.
 * Issue: https://github.com/vtellier/OpenMaintenance/issues/189
 * Fixed in: c833c62
 *
 * Since #322 the picker opens from the edit form's Icon field; the detail
 * header's avatar that opened it here is gone.
 */
test('the icon picker opens a second time without an error', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Icon Picker Twice Dinghy', icon: '⛵' })
  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)

  const emojiData = /\/data[^/]*\.json$/
  const choose = page.getByRole('button', { name: 'Choose icon' })
  const firstLoad = page.waitForResponse(r => r.request().method() === 'GET' && emojiData.test(new URL(r.url()).pathname))
  await choose.click()
  expect((await firstLoad).status()).toBe(200)
  // The picker renders its emoji only once the data is in IndexedDB; closing
  // before that would make the second opening load it again, with no HEAD.
  await expect(page.locator('emoji-picker').getByRole('menuitem').first()).toBeVisible()
  await page.locator('.icon-picker__backdrop').click({ position: { x: 5, y: 5 } })
  await expect(page.locator('.icon-picker__popover')).toBeHidden()

  const check = page.waitForResponse(r => r.request().method() === 'HEAD' && emojiData.test(new URL(r.url()).pathname))
  await choose.click()
  expect((await check).status()).toBe(200)
  await expect(page.getByRole('button', { name: 'Reset to 🔧' })).toBeVisible()
})
